/**
 * M1 WebSocket 端到端测试
 * 覆盖：握手鉴权、SEND/ACK/PUSH、DELIVERED、READ、PING/PONG、离线同步、无效 token
 * 运行：node scripts/ws-e2e.mjs
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:8081/ws';

let pass = 0;
let fail = 0;
const ok = (name) => { pass += 1; console.log('PASS  ' + name); };
const bad = (name, detail) => { fail += 1; console.log('FAIL  ' + name + (detail ? '  [' + detail + ']' : '')); };
const check = (name, cond, detail) => { if (cond) ok(name); else bad(name, detail); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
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

  send(frame) {
    this.ws.send(JSON.stringify(frame));
  }

  close() {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

async function connect(token) {
  const client = new WsClient(token);
  const connected = await client.waitFor((f) => f.type === 'CONNECTED');
  return { client, connected };
}

const suffix = Date.now();
const aliceName = 'ws_alice_' + suffix;
const bobName = 'ws_bob_' + suffix;
const password = 'wspass123';

try {
  console.log('== 准备账号与好友关系 ==');
  const regA = await api('POST', '/api/v1/auth/register', null,
    { username: aliceName, password, nickname: 'WS Alice' });
  check('注册 Alice', regA.json?.code === 0, JSON.stringify(regA.json?.message));
  const tokenA = regA.json.data.accessToken;

  const regB = await api('POST', '/api/v1/auth/register', null,
    { username: bobName, password, nickname: 'WS Bob' });
  check('注册 Bob', regB.json?.code === 0, JSON.stringify(regB.json?.message));
  const tokenB = regB.json.data.accessToken;

  const meA = await api('GET', '/api/v1/users/me', tokenA);
  const meB = await api('GET', '/api/v1/users/me', tokenB);
  const uidA = meA.json.data.id;
  const uidB = meB.json.data.id;

  await api('POST', '/api/v1/friends/requests', tokenA, { toUserId: uidB, message: 'ws test' });
  const incoming = await api('GET', '/api/v1/friends/requests', tokenB);
  const request = incoming.json.data.find((r) => r.fromUser.id === uidA);
  check('好友申请存在', Boolean(request));
  await api('POST', '/api/v1/friends/requests/' + request.id + '/accept', tokenB);

  const conv = await api('POST', '/api/v1/conversations/single', tokenA, { peerUserId: uidB });
  const cid = conv.json.data.conversationId;
  check('创建会话', Boolean(cid));

  console.log('== WebSocket 连接 ==');
  const alice = await connect(tokenA);
  const bob = await connect(tokenB);
  check('Alice 连接成功', alice.connected.type === 'CONNECTED');
  check('Bob 连接成功', bob.connected.type === 'CONNECTED');

  console.log('== SEND / ACK / PUSH ==');
  const clientMsgId1 = 'ws1_' + suffix;
  alice.client.send({
    type: 'SEND', conversationId: cid, clientMsgId: clientMsgId1,
    contentType: 'TEXT', content: 'WebSocket 第一条消息'
  });
  const ack1 = await alice.client.waitFor((f) => f.type === 'ACK' && f.clientMsgId === clientMsgId1);
  check('ACK status=PERSISTED', ack1.status === 'PERSISTED');
  check('第一条消息 seq=1', String(ack1.seq) === '1', String(ack1.seq));

  const push1 = await bob.client.waitFor((f) => f.type === 'PUSH' && f.serverMsgId === ack1.serverMsgId);
  check('Bob 收到 PUSH', push1.content === 'WebSocket 第一条消息');
  check('PUSH 发送者正确', push1.senderId === uidA);

  console.log('== DELIVERED / READ ==');
  bob.client.send({ type: 'DELIVERED', conversationId: cid, serverMsgId: ack1.serverMsgId });
  const delivered = await alice.client.waitFor((f) => f.type === 'DELIVERED' && f.serverMsgId === ack1.serverMsgId);
  check('Alice 收到送达回执', delivered.userId === uidB);

  bob.client.send({ type: 'READ', conversationId: cid, seq: ack1.seq });
  const read = await alice.client.waitFor((f) => f.type === 'READ' && f.conversationId === cid);
  check('Alice 收到已读回执', read.userId === uidB && String(read.seq) === String(ack1.seq));

  console.log('== 心跳 ==');
  alice.client.send({ type: 'PING' });
  const pong = await alice.client.waitFor((f) => f.type === 'PONG');
  check('PING/PONG 正常', Boolean(pong.serverTime));

  console.log('== 离线消息同步 ==');
  bob.client.close();
  await sleep(400);
  const clientMsgId2 = 'ws2_' + suffix;
  alice.client.send({
    type: 'SEND', conversationId: cid, clientMsgId: clientMsgId2,
    contentType: 'TEXT', content: 'Bob 离线时发送的消息'
  });
  const ack2 = await alice.client.waitFor((f) => f.type === 'ACK' && f.clientMsgId === clientMsgId2);
  check('离线期间消息已持久化 seq=2', String(ack2.seq) === '2', String(ack2.seq));

  const bob2 = await connect(tokenB);
  check('Bob 重连成功', bob2.connected.type === 'CONNECTED');
  const sync = await api('GET', '/api/v1/conversations/' + cid + '/sync?afterSeq=1', tokenB);
  const syncedMessages = sync.json?.data?.messages || [];
  check('增量同步拉到离线消息', syncedMessages.length === 1 && String(syncedMessages[0].seq) === '2',
    JSON.stringify(sync.json?.data));

  console.log('== 无效 token ==');
  const closed = await new Promise((resolve) => {
    const ws = new WebSocket(WS_URL + '?token=invalid-token');
    const timer = setTimeout(() => resolve(false), 3000);
    ws.onclose = () => { clearTimeout(timer); resolve(true); };
    ws.onerror = () => { clearTimeout(timer); resolve(true); };
  });
  check('无效 token 被拒绝连接', closed);

  alice.client.close();
  bob2.client.close();
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail > 0 ? 1 : 0);
