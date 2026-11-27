/**
 * AI 流式操作 E2E：
 * - 停止生成：收到首个 delta 后调用 cancel，已生成部分落库
 * - 流式 done 返回 messageId
 * - 点赞/点踩、取消评价、越权拒绝
 * - 重新生成：替换旧回答，不新增 user 消息
 */
const BASE = (process.env.BASE || 'http://127.0.0.1:8080') + '/api/v1';
let pass = 0;
let fail = 0;
const check = (name, ok, detail) => {
  if (ok) {
    pass++;
    console.log('PASS', name);
  } else {
    fail++;
    console.log('FAIL', name, detail || '');
  }
};

async function api(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(120_000)
  });
  return {status: response.status, json: await response.json().catch(() => null)};
}

function parseBlock(block) {
  let event = 'message';
  const data = [];
  block.split('\n').forEach((line) => {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  });
  if (!data.length) return null;
  let payload = data.join('\n');
  try {
    payload = JSON.parse(payload);
  } catch (e) {
    // plain text
  }
  return {event, payload};
}

const suffix = Date.now().toString(36);
const userToken = (await api('POST', '/auth/register', null, {
  username: 'stream_' + suffix,
  password: 'streampass123',
  nickname: 'Stream E2E'
})).json?.data?.accessToken;
const otherToken = (await api('POST', '/auth/register', null, {
  username: 'stream2_' + suffix,
  password: 'streampass123',
  nickname: 'Stream Other'
})).json?.data?.accessToken;
if (!userToken || !otherToken) {
  console.error('注册测试用户失败');
  process.exit(1);
}

async function createConversation(title) {
  const response = await api('POST', '/ai/conversations', userToken, {title});
  return String(response.json?.data?.id || '');
}

const conversations = [];
try {
  // ---- 停止生成 ----
  const cancelConversation = await createConversation('停止生成');
  conversations.push(cancelConversation);
  const controller = new AbortController();
  const streamResponse = await fetch(BASE + '/ai/chat/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      Authorization: 'Bearer ' + userToken
    },
    body: JSON.stringify({
      sessionId: cancelConversation,
      clientRequestId: 'stream_cancel_' + suffix,
      message: '请详细解释 Java 垃圾回收机制，至少写 1000 字，分点说明。'
    }),
    signal: controller.signal
  });
  check('流式请求成功', streamResponse.ok, String(streamResponse.status));
  const reader = streamResponse.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let partial = '';
  while (!partial) {
    const {value, done} = await reader.read();
    if (done) break;
    buffer += decoder.decode(value || new Uint8Array(), {stream: true}).replace(/\r\n/g, '\n');
    let boundary = buffer.indexOf('\n\n');
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const parsed = parseBlock(block);
      if (parsed && parsed.event === 'delta') {
        partial += parsed.payload.content || '';
      }
      boundary = buffer.indexOf('\n\n');
    }
  }
  check('收到首个流式片段', partial.length > 0, 'empty');
  const cancelled = await api('POST', '/ai/chat/cancel?sessionId=' +
    encodeURIComponent(cancelConversation), userToken);
  check('取消接口命中活动流', cancelled.json?.data?.cancelled === true,
    JSON.stringify(cancelled.json));
  controller.abort();
  try { await reader.cancel(); } catch (e) { /* ignore */ }

  let cancelMessages = [];
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const listed = await api('GET', '/ai/conversations/' +
      encodeURIComponent(cancelConversation) + '/messages?limit=50', userToken);
    cancelMessages = listed.json?.data || [];
    if (cancelMessages.some((message) => message.role === 'assistant')) break;
  }
  const partialSaved = cancelMessages.filter((message) => message.role === 'assistant').pop();
  check('停止后保留用户消息',
    cancelMessages.some((message) => message.role === 'user'), JSON.stringify(cancelMessages));
  check('停止后已生成部分落库', Boolean(partialSaved && partialSaved.content),
    JSON.stringify(cancelMessages.map((m) => [m.role, m.content])));
  check('落库内容与已收到片段一致',
    Boolean(partialSaved && partialSaved.content &&
      (partialSaved.content.startsWith(partial.slice(0, Math.min(12, partial.length))) ||
        partial.startsWith(partialSaved.content.slice(0, Math.min(12, partialSaved.content.length))))),
    `saved=${(partialSaved?.content || '').slice(0, 40)} partial=${partial.slice(0, 40)}`);

  // ---- 流式 done 的 messageId ----
  const doneConversation = await createConversation('流式 messageId');
  conversations.push(doneConversation);
  const doneResponse = await fetch(BASE + '/ai/chat/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      Authorization: 'Bearer ' + userToken
    },
    body: JSON.stringify({
      sessionId: doneConversation,
      clientRequestId: 'stream_done_' + suffix,
      message: '只回答两个字：收到'
    }),
    signal: AbortSignal.timeout(120_000)
  });
  check('第二个流式请求成功', doneResponse.ok, String(doneResponse.status));
  const doneRaw = (await doneResponse.text()).replace(/\r\n/g, '\n');
  let donePayload = null;
  for (const block of doneRaw.split('\n\n')) {
    const parsed = parseBlock(block);
    if (parsed && parsed.event === 'done') donePayload = parsed.payload;
  }
  check('done 事件包含 messageId',
    Boolean(donePayload && donePayload.messageId), JSON.stringify(donePayload));

  // ---- 反馈 / 重新生成 ----
  const actionConversation = await createConversation('反馈与重新生成');
  conversations.push(actionConversation);
  const chat = await api('POST', '/ai/chat', userToken, {
    sessionId: actionConversation,
    clientRequestId: 'feedback_' + suffix,
    message: '用一句话说明什么是 HTTP。'
  });
  const firstMessageId = chat.json?.data?.messageId;
  check('同步对话返回 messageId', Boolean(firstMessageId), JSON.stringify(chat.json));
  check('对话回答非空', Boolean(chat.json?.data?.answer), JSON.stringify(chat.json));

  const like = await api('POST', '/ai/conversations/' + actionConversation +
    '/messages/' + firstMessageId + '/feedback', userToken, {feedback: 'LIKE'});
  check('点赞成功', like.json?.data?.feedback === 'LIKE', JSON.stringify(like.json));
  const likeList = await api('GET', '/ai/conversations/' + actionConversation + '/messages', userToken);
  check('点赞已持久化',
    (likeList.json?.data || []).some((message) => String(message.id) === String(firstMessageId) &&
      message.feedback === 'LIKE'), JSON.stringify(likeList.json?.data));

  const forbidden = await api('POST', '/ai/conversations/' + actionConversation +
    '/messages/' + firstMessageId + '/feedback', otherToken, {feedback: 'DISLIKE'});
  check('不能评价他人消息', forbidden.status === 404, String(forbidden.status));

  const before = await api('GET', '/ai/conversations/' + actionConversation + '/messages', userToken);
  const beforeCount = (before.json?.data || []).length;
  const regenerated = await api('POST', '/ai/conversations/' +
    actionConversation + '/regenerate', userToken);
  check('重新生成成功', regenerated.json?.code === 0 && Boolean(regenerated.json.data.answer),
    JSON.stringify(regenerated.json));
  check('重新生成返回新 messageId',
    regenerated.json?.data?.messageId &&
      String(regenerated.json.data.messageId) !== String(firstMessageId),
    `${firstMessageId} -> ${regenerated.json?.data?.messageId}`);
  const after = await api('GET', '/ai/conversations/' + actionConversation + '/messages', userToken);
  const afterMessages = after.json?.data || [];
  check('重新生成不新增消息', afterMessages.length === beforeCount,
    `${beforeCount} -> ${afterMessages.length}`);
  check('重新生成不新增 user 消息',
    afterMessages.filter((message) => message.role === 'user').length === 1,
    JSON.stringify(afterMessages.map((m) => m.role)));
  check('旧回答已被替换',
    !afterMessages.some((message) => String(message.id) === String(firstMessageId)),
    JSON.stringify(afterMessages.map((m) => m.id)));

  const newMessageId = regenerated.json?.data?.messageId;
  const dislike = await api('POST', '/ai/conversations/' + actionConversation +
    '/messages/' + newMessageId + '/feedback', userToken, {feedback: 'DISLIKE'});
  check('点踩成功', dislike.json?.data?.feedback === 'DISLIKE', JSON.stringify(dislike.json));
  const cleared = await api('POST', '/ai/conversations/' + actionConversation +
    '/messages/' + newMessageId + '/feedback', userToken, {feedback: 'NONE'});
  check('取消评价', cleared.json?.data?.feedback == null, JSON.stringify(cleared.json));
} catch (error) {
  fail++;
  console.error('STREAM ACTIONS E2E ERROR:', error?.stack || error);
} finally {
  for (const conversationId of conversations) {
    await api('DELETE', '/ai/conversations/' + conversationId, userToken).catch(() => null);
  }
}

console.log('\n结果:', pass, '/', pass + fail);
process.exit(fail ? 1 : 0);
