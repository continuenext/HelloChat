/**
 * AI 助手 E2E：
 * - 状态、知识库、对话、记忆、内容审核
 * - 模型不可用时允许降级响应；REQUIRE_MODEL=1 时要求真实模型成功
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const REQUIRE_MODEL = process.env.REQUIRE_MODEL === '1';
const REQUIRE_MCP = process.env.REQUIRE_MCP === '1';
let pass = 0;
let fail = 0;
const ok = (n) => { pass += 1; console.log('PASS  ' + n); };
const bad = (n, d) => { fail += 1; console.log('FAIL  ' + n + (d ? '  [' + d + ']' : '')); };
const check = (n, c, d) => { if (c) ok(n); else bad(n, d); };

async function api(method, path, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + '/api/v1' + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function streamChat(token, conversationId, message) {
  const res = await fetch(BASE + '/api/v1/ai/chat/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      Authorization: 'Bearer ' + token
    },
    body: JSON.stringify({ sessionId: conversationId, message })
  });
  if (!res.ok) {
    return { events: [], text: '', status: res.status };
  }
  const raw = await res.text();
  const events = [];
  let text = '';
  for (const block of raw.replace(/\r\n/g, '\n').split('\n\n')) {
    if (!block.trim()) continue;
    let event = 'message';
    const data = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (!data.length) continue;
    events.push(event);
    if (event === 'delta') {
      try { text += JSON.parse(data.join('\n')).content || ''; } catch (e) { /* ignore */ }
    }
  }
  return { events, text, status: res.status };
}

const suffix = Date.now();
const registered = await api('POST', '/auth/register', null,
  { username: 'ai_e2e_' + suffix, password: 'aipass123', nickname: 'AIE2E' });
const token = registered.json.data.accessToken;
const adminLogin = await api('POST', '/auth/login', null, {
  account: process.env.ADMIN_ACCOUNT || 'demo001',
  password: process.env.ADMIN_PASSWORD || 'demo123456'
});
const adminToken = adminLogin.json?.data?.accessToken || token;

const createdConversation = await api('POST', '/ai/conversations', token, { title: 'AI E2E' });
const conversationId = createdConversation.json?.data?.id;
check('创建 AI 会话', Boolean(conversationId), JSON.stringify(createdConversation.json));
const conversations = await api('GET', '/ai/conversations', token);
check('会话列表包含新会话', (conversations.json?.data || [])
  .some((item) => String(item.id) === String(conversationId)), JSON.stringify(conversations.json));

try {
  const status = await api('GET', '/ai/status', token);
  check('AI 状态可用', status.json?.data?.enabled === true, JSON.stringify(status.json?.data));
  check('RAG 已就绪', status.json?.data?.ragReady === true, JSON.stringify(status.json?.data));
  check('向量库为 pgvector', status.json?.data?.vectorStore === 'pgvector',
    JSON.stringify(status.json?.data?.vectorStore));
  check('MCP 至少加载 2 个工具', (status.json?.data?.mcpTools || []).length >= 2,
    JSON.stringify(status.json?.data?.mcpTools));

  const denied = await api('POST', '/ai/knowledge', token, {
    title: '普通用户知识', content: '普通用户不应该能写入全局知识库。'
  });
  check('普通用户不能写全局知识库', denied.status === 403, String(denied.status));

  const legacyMarker = 'LEGACY-RAG-' + suffix;
  const knowledge = await api('POST', '/ai/knowledge', adminToken, {
    title: '测试知识',
    content: 'HelloChat 旧版全局知识测试标记：' + legacyMarker
  });
  check('管理员知识库写入成功', knowledge.json?.code === 0, JSON.stringify(knowledge.json?.message));

  const search = await api('GET', '/ai/search?q=' + encodeURIComponent(legacyMarker), adminToken);
  check('RAG 检索返回结果',
    (search.json?.data?.hits || []).length > 0,
    JSON.stringify(search.json?.data));

  const chat = await api('POST', '/ai/chat', token, {
    sessionId: conversationId, message: '红包会不会超发？'
  });
  check('AI 对话返回非空', chat.json?.code === 0 && Boolean(chat.json?.data?.answer),
    JSON.stringify(chat.json?.data));
  check('回答带知识库引用', (chat.json?.data?.citations || []).length > 0,
    JSON.stringify(chat.json?.data?.citations));
  if (REQUIRE_MODEL) {
    check('真实模型调用成功', chat.json?.data?.modelAvailable === true,
      JSON.stringify(chat.json?.data));
  } else if (chat.json?.data?.modelAvailable === false) {
    console.log('WARN  当前模型不可用，已返回降级提示');
  }

  const stream = await streamChat(token, conversationId, '用一句话介绍 HelloChat');
  check('SSE 包含 meta/delta/done',
    stream.events.includes('meta') && stream.events.includes('delta') && stream.events.includes('done'),
    JSON.stringify(stream.events));
  check('SSE 增量文本非空', stream.text.trim().length > 0, stream.text.slice(0, 120));

  if (chat.json?.data?.modelAvailable !== false) {
    const usage = await api('GET', '/ai/usage?days=1', adminToken);
    const chatUsage = (usage.json?.data?.items || [])
      .find((item) => item.type === 'CHAT');
    check('对话 token 用量已入库',
      Number(chatUsage?.inputTokens || 0) > 0,
      JSON.stringify(chatUsage));
    check('对话输出 token 已单独记录',
      chatUsage && Object.prototype.hasOwnProperty.call(chatUsage, 'outputTokens'),
      JSON.stringify(chatUsage));
  }

  if (REQUIRE_MCP) {
    const calc = await api('POST', '/ai/chat', token, {
      sessionId: conversationId, message: '请调用 MCP 计算器工具计算 (12345*6789)+42，只回答最终数字'
    });
    check('MCP 工具调用成功', (calc.json?.data?.answer || '').includes('83810247'),
      calc.json?.data?.answer);
  }

  const history = await api('GET', '/ai/history?sessionId=' + conversationId, token);
  const roles = (history.json?.data?.turns || []).map((t) => t.role);
  check('对话记忆包含 user/assistant',
    roles.includes('user') && roles.includes('assistant'), JSON.stringify(roles));

  const blocked = await api('POST', '/ai/chat', token, {
    sessionId: conversationId, message: '这是诈骗内容'
  });
  check('AI 输入敏感词被拒绝', blocked.status === 400, String(blocked.status));

  const anonymous = await api('POST', '/ai/chat', null, {
    sessionId: conversationId, message: 'hi'
  });
  check('AI 接口需要登录', anonymous.status === 401, String(anonymous.status));
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}
console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
