/**
 * 消息补全 E2E：引用、@提醒、撤回、转发、热缓存遮蔽
 * 运行：node scripts/message-actions-e2e.mjs
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:8081/ws';

let pass = 0;
let fail = 0;
const ok = (name) => { pass += 1; console.log('PASS  ' + name); };
const bad = (name, detail) => { fail += 1; console.log('FAIL  ' + name + (detail ? '  [' + detail + ']' : '')); };
const check = (name, cond, detail) => { if (cond) ok(name); else bad(name, detail); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(method, path, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + '/api/v1' + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

class WsClient {
  constructor(token) {
    this.frames = [];
    this.waiters = [];
    this.ws = new WebSocket(WS_URL + '?token=' + encodeURIComponent(token));
    this.ws.onmessage = (event) => {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      this.frames.push(data);
      for (let i = this.waiters.length - 1; i >= 0; i -= 1) {
        const waiter = this.waiters[i];
        if (waiter.predicate(data)) {
          clearTimeout(waiter.timer);
          this.waiters.splice(i, 1);
          waiter.resolve(data);
        }
      }
    };
  }

  waitFor(predicate, timeout = 6000) {
    const existing = this.frames.find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(
        'timeout waiting for ws frame; received=' + JSON.stringify(this.frames))), timeout);
      this.waiters.push({ predicate, resolve, timer });
    });
  }

  send(frame) { this.ws.send(JSON.stringify(frame)); }

  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

async function connect(token) {
  const client = new WsClient(token);
  await client.waitFor((frame) => frame.type === 'CONNECTED');
  return client;
}

async function register(name) {
  const res = await api('POST', '/auth/register', null,
    { username: name, password: 'actpass123', nickname: name });
  if (res.json?.code !== 0) throw new Error('register failed: ' + JSON.stringify(res.json));
  const token = res.json.data.accessToken;
  const me = await api('GET', '/users/me', token);
  return { token, id: String(me.json.data.id), name };
}

async function befriend(a, b) {
  await api('POST', '/friends/requests', a.token, { toUserId: b.id, message: 'actions test' });
  const incoming = await api('GET', '/friends/requests', b.token);
  const request = incoming.json.data.find((item) => String(item.fromUser.id) === String(a.id));
  await api('POST', '/friends/requests/' + request.id + '/accept', b.token);
}

async function waitUntil(fn, timeout = 3000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(100);
  }
  return false;
}

function parseExtra(message) {
  try { return message?.extra ? JSON.parse(message.extra) : {}; } catch { return {}; }
}

const suffix = Date.now();
const A = await register('act_a_' + suffix);
const B = await register('act_b_' + suffix);
const C = await register('act_c_' + suffix);

try {
  await befriend(A, B);
  await befriend(A, C);
  ok('A 与 B/C 成为好友');

  const singleAB = await api('POST', '/conversations/single', A.token, { peerUserId: B.id });
  const singleAC = await api('POST', '/conversations/single', A.token, { peerUserId: C.id });
  const cidAB = String(singleAB.json.data.conversationId);
  const cidAC = String(singleAC.json.data.conversationId);
  check('创建单聊会话', Boolean(cidAB && cidAC));

  const createdGroup = await api('POST', '/groups', A.token,
    { name: '消息动作测试群', memberIds: [B.id, C.id] });
  const groupCid = String(createdGroup.json.data.conversationId);
  check('创建测试群', Boolean(groupCid), JSON.stringify(createdGroup.json?.message));

  const wsA = await connect(A.token);
  const wsB = await connect(B.token);
  ok('WebSocket 连接');

  console.log('== 引用回复 ==');
  const source = await api('POST', '/conversations/' + cidAB + '/messages', A.token, {
    clientMsgId: 'src_' + suffix, contentType: 'TEXT', content: '这是一条被引用的原始消息'
  });
  check('发送原始消息', source.json?.code === 0);
  const quoted = await api('POST', '/conversations/' + cidAB + '/messages', B.token, {
    clientMsgId: 'quote_' + suffix,
    contentType: 'TEXT',
    content: '收到，我引用一下',
    quoteMessageId: source.json.data.id
  });
  const quoteExtra = parseExtra(quoted.json?.data);
  check('引用消息成功', quoted.json?.code === 0 && quoteExtra.quote?.messageId === String(source.json.data.id),
    JSON.stringify(quoted.json?.data));
  check('引用快照包含摘要', String(quoteExtra.quote?.snippet || '').includes('被引用'));

  const wsQuoteId = 'wsquote_' + suffix;
  wsB.send({
    type: 'SEND', conversationId: cidAB, clientMsgId: wsQuoteId,
    contentType: 'TEXT', content: '通过 WebSocket 引用',
    quoteMessageId: source.json.data.id
  });
  const wsQuoteAck = await wsB.waitFor((frame) =>
    frame.type === 'ACK' && frame.clientMsgId === wsQuoteId);
  check('WS SEND 支持引用', parseExtra({ extra: wsQuoteAck.extra }).quote?.messageId ===
    String(source.json.data.id), JSON.stringify(wsQuoteAck));

  console.log('== @ 提醒 ==');
  const mention = await api('POST', '/conversations/' + groupCid + '/messages', A.token, {
    clientMsgId: 'mention_' + suffix,
    contentType: 'TEXT',
    content: '@' + B.name + ' @' + C.name + ' 请查看群消息',
    mentions: [B.id, C.id]
  });
  const mentionExtra = parseExtra(mention.json?.data);
  check('@ 消息发送成功', mention.json?.code === 0, JSON.stringify(mention.json?.message));
  check('@ 成员写入 extra',
    (mentionExtra.mentions || []).length === 2 && mentionExtra.mentions.includes(B.id),
    JSON.stringify(mentionExtra.mentions));
  const mentionPush = await wsB.waitFor((frame) =>
    frame.type === 'PUSH' && frame.serverMsgId === mention.json.data.id);
  check('接收方 PUSH 带 @ 元数据',
    (parseExtra(mentionPush).mentions || []).includes(B.id), JSON.stringify(mentionPush));
  const mentioned = await waitUntil(async () => {
    const notices = await api('GET', '/notifications', B.token);
    return (notices.json?.data || []).some((notice) =>
      notice.type === 'GROUP_MENTION' && String(notice.payload || '').includes(mention.json.data.id));
  });
  check('被 @ 用户收到通知', mentioned);

  console.log('== 撤回 ==');
  const toRecall = await api('POST', '/conversations/' + cidAB + '/messages', A.token, {
    clientMsgId: 'recall_' + suffix, contentType: 'TEXT', content: '这条消息将被撤回'
  });
  await wsB.waitFor((frame) => frame.type === 'PUSH' && frame.serverMsgId === toRecall.json.data.id);
  const recalled = await api('POST',
    '/conversations/' + cidAB + '/messages/' + toRecall.json.data.id + '/recall', A.token);
  check('发送者撤回成功', recalled.json?.code === 0 && recalled.json?.data?.recalled === true,
    JSON.stringify(recalled.json?.data));
  const recallPush = await wsB.waitFor((frame) =>
    frame.type === 'RECALL' && frame.serverMsgId === toRecall.json.data.id);
  check('接收方收到 RECALL 帧', Boolean(recallPush));

  const forbidden = await api('POST',
    '/conversations/' + cidAB + '/messages/' + toRecall.json.data.id + '/recall', B.token);
  check('非发送者不能撤回', forbidden.status === 403, String(forbidden.status));

  const history = await api('GET', '/conversations/' + cidAB + '/messages?limit=20', B.token);
  const recalledInHistory = (history.json?.data?.messages || [])
    .find((message) => String(message.id) === String(toRecall.json.data.id));
  check('历史消息遮蔽撤回内容',
    recalledInHistory?.recalled === true && recalledInHistory?.content === '',
    JSON.stringify(recalledInHistory));

  const sync = await api('GET', '/conversations/' + cidAB + '/sync?afterSeq=0', B.token);
  const recalledInSync = (sync.json?.data?.messages || [])
    .find((message) => String(message.id) === String(toRecall.json.data.id));
  check('离线同步遮蔽撤回内容',
    recalledInSync?.recalled === true && recalledInSync?.content === '',
    JSON.stringify(recalledInSync));

  console.log('== 转发 ==');
  const forwardSource = await api('POST', '/conversations/' + cidAB + '/messages', A.token, {
    clientMsgId: 'fwd_src_' + suffix, contentType: 'TEXT', content: '需要转发的内容'
  });
  const forward = await api('POST',
    '/conversations/' + cidAB + '/messages/' + forwardSource.json.data.id + '/forward', A.token, {
      requestId: 'f' + suffix,
      targetConversationIds: [groupCid, cidAC]
    });
  check('多会话转发成功', (forward.json?.data || []).length === 2,
    JSON.stringify(forward.json?.data));
  check('转发消息带来源信息',
    (forward.json?.data || []).every((message) =>
      parseExtra(message).forwardedFrom?.messageId === String(forwardSource.json.data.id)),
    JSON.stringify((forward.json?.data || []).map(parseExtra)));
  await wsB.waitFor((frame) =>
    frame.type === 'PUSH' && frame.conversationId === groupCid &&
    frame.content === '需要转发的内容');

  const repeat = await api('POST',
    '/conversations/' + cidAB + '/messages/' + forwardSource.json.data.id + '/forward', A.token, {
      requestId: 'f' + suffix,
      targetConversationIds: [groupCid, cidAC]
    });
  check('重复转发幂等',
    (repeat.json?.data || []).map((item) => item.seq).join(',') ===
    (forward.json?.data || []).map((item) => item.seq).join(','),
    JSON.stringify({ first: forward.json?.data, repeat: repeat.json?.data }));

  const recallForward = await api('POST',
    '/conversations/' + cidAB + '/messages/' + toRecall.json.data.id + '/forward', A.token, {
      requestId: 'rf' + suffix, targetConversationIds: [groupCid]
    });
  check('不能转发已撤回消息', recallForward.status === 400, String(recallForward.status));

  wsA.close();
  wsB.close();
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
