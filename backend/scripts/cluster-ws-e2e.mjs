/**
 * 多网关实例验证：
 * - Alice 连接网关 1（8081），Bob/Carol 连接网关 2（8083）
 * - 验证跨实例消息 PUSH、DELIVERED 回执、跨实例 NOTIFY
 * 前置：两个应用实例共享同一 MySQL/Redis，第二个实例用 REALTIME_PORT=8083 启动。
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const WS1 = process.env.WS1 || 'ws://127.0.0.1:8081/ws';
const WS2 = process.env.WS2 || 'ws://127.0.0.1:8083/ws';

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
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

class WsClient {
  constructor(url, token) {
    this.frames = [];
    this.waiters = [];
    this.ws = new WebSocket(url + '?token=' + encodeURIComponent(token));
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
        'timeout; received=' + JSON.stringify(this.frames))), timeout);
      this.waiters.push({ predicate, resolve, timer });
    });
  }
  send(frame) { this.ws.send(JSON.stringify(frame)); }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

async function connect(url, token) {
  const client = new WsClient(url, token);
  await client.waitFor((f) => f.type === 'CONNECTED');
  return client;
}

async function register(name) {
  const res = await api('POST', '/auth/register', null,
    { username: name, password: 'clusterpass123', nickname: name });
  if (res.json?.code !== 0) throw new Error('register failed: ' + JSON.stringify(res.json));
  const token = res.json.data.accessToken;
  const me = await api('GET', '/users/me', token);
  return { token, id: me.json.data.id, name };
}

const suffix = Date.now();
const A = await register('cl_a_' + suffix);
const B = await register('cl_b_' + suffix);
const C = await register('cl_c_' + suffix);

try {
  // A-B 好友
  await api('POST', '/friends/requests', A.token, { toUserId: B.id, message: 'cluster' });
  const incoming = await api('GET', '/friends/requests', B.token);
  const request = incoming.json.data.find((r) => String(r.fromUser.id) === String(A.id));
  await api('POST', '/friends/requests/' + request.id + '/accept', B.token);
  const conv = await api('POST', '/conversations/single', A.token, { peerUserId: B.id });
  const cid = conv.json.data.conversationId;
  ok('准备账号/好友/会话完成');

  const wsA = await connect(WS1, A.token);
  const wsB = await connect(WS2, B.token);
  const wsC = await connect(WS2, C.token);
  ok('Alice 连接网关1，Bob/Carol 连接网关2');

  const clientMsgId = 'cluster_' + suffix;
  wsA.send({
    type: 'SEND', conversationId: cid, clientMsgId,
    contentType: 'TEXT', content: '跨网关消息'
  });
  const ack = await wsA.waitFor((f) => f.type === 'ACK' && f.clientMsgId === clientMsgId);
  check('网关1发送 ACK', Boolean(ack.serverMsgId));

  const pushB = await wsB.waitFor((f) => f.type === 'PUSH' && f.content === '跨网关消息');
  check('消息跨网关推送到网关2', pushB.senderId === A.id);

  wsB.send({ type: 'DELIVERED', conversationId: cid, serverMsgId: ack.serverMsgId });
  const delivered = await wsA.waitFor((f) => f.type === 'DELIVERED' && f.serverMsgId === ack.serverMsgId);
  check('DELIVERED 跨网关回传', delivered.userId === B.id);

  wsB.send({
    type: 'SEND', conversationId: cid, clientMsgId: 'cluster_b_' + suffix,
    contentType: 'TEXT', content: '网关2回复'
  });
  const pushA = await wsA.waitFor((f) => f.type === 'PUSH' && f.content === '网关2回复');
  check('网关2消息跨网关推送到网关1', pushA.senderId === B.id);

  // 跨实例通知：A 在网关1 发起好友申请，C 在网关2 收到 NOTIFY
  await api('POST', '/friends/requests', A.token, { toUserId: C.id, message: '跨实例通知' });
  const notifyC = await wsC.waitFor((f) => f.type === 'NOTIFY' && f.notifyType === 'FRIEND_REQUEST');
  check('NOTIFY 跨网关实时推送', notifyC.content.includes('好友申请') || notifyC.title.includes('好友申请'));

  wsA.close(); wsB.close(); wsC.close();
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
