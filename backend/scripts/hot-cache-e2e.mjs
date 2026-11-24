/**
 * 热消息缓存验证：
 * - 发送 25 条消息（低于限流阈值）
 * - 连续两次拉取最近 20 条，第二次应命中 Redis 热缓存
 * - 校验 /actuator/prometheus 的 hotcache hit 指标增长
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:8081/ws';

let pass = 0;
let fail = 0;
const ok = (n) => { pass += 1; console.log('PASS  ' + n); };
const bad = (n, d) => { fail += 1; console.log('FAIL  ' + n + (d ? '  [' + d + ']' : '')); };
const check = (n, c, d) => { if (c) ok(n); else bad(n, d); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + '/api/v1' + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body)
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || (json && json.code !== 0)) throw new Error((json && json.message) || ('HTTP ' + res.status));
  return json ? json.data : null;
}

async function register(name) {
  const data = await api('POST', '/auth/register', null,
    { username: name, password: 'cachepass123', nickname: name });
  const me = await api('GET', '/users/me', data.accessToken);
  return { token: data.accessToken, id: me.id };
}

async function connect(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL + '?token=' + encodeURIComponent(token));
    const timer = setTimeout(() => reject(new Error('ws timeout')), 6000);
    const acks = new Map();
    ws.onmessage = (event) => {
      let frame;
      try { frame = JSON.parse(event.data); } catch { return; }
      if (frame.type === 'CONNECTED') {
        clearTimeout(timer);
        resolve({ ws, acks, waitAck: (id) => new Promise((res, rej) => {
          const t = setTimeout(() => rej(new Error('ack timeout')), 5000);
          acks.set(id, { res, t });
        }) });
        return;
      }
      if (frame.type === 'ACK' && acks.has(frame.clientMsgId)) {
        const waiter = acks.get(frame.clientMsgId);
        clearTimeout(waiter.t);
        acks.delete(frame.clientMsgId);
        waiter.res(frame);
      }
    };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('ws error')); };
  });
}

async function hotcacheHits() {
  const res = await fetch(BASE + '/actuator/prometheus');
  const text = await res.text();
  const match = text.match(/^hellochat_hotcache_hit_total\s+([0-9.]+)/m);
  return match ? Number(match[1]) : 0;
}

const suffix = Date.now();
const A = await register('cache_a_' + suffix);
const B = await register('cache_b_' + suffix);
await api('POST', '/friends/requests', A.token, { toUserId: B.id, message: 'cache' });
const incoming = await api('GET', '/friends/requests', B.token);
const request = incoming.find((r) => String(r.fromUser.id) === String(A.id));
await api('POST', '/friends/requests/' + request.id + '/accept', B.token);
const conversation = await api('POST', '/conversations/single', A.token, { peerUserId: B.id });
const cid = conversation.conversationId;

const { ws, waitAck } = await connect(A.token);
for (let i = 1; i <= 25; i += 1) {
  const clientMsgId = 'cache_' + suffix + '_' + i;
  const ackPromise = waitAck(clientMsgId);
  ws.send(JSON.stringify({
    type: 'SEND', conversationId: cid, clientMsgId,
    contentType: 'TEXT', content: 'cached-message-' + i
  }));
  await ackPromise;
  await sleep(80);
}
await sleep(400);
check('25 条消息全部发送成功', true);

const hitsBefore = await hotcacheHits();
const page1 = await api('GET', '/conversations/' + cid + '/messages?limit=20', B.token);
check('历史消息返回 20 条', page1.messages.length === 20, String(page1.messages.length));
check('最新一条 seq=25', page1.messages[19].seq === 25, String(page1.messages[19].seq));
const page2 = await api('GET', '/conversations/' + cid + '/messages?limit=20', B.token);
check('第二次读取仍返回 20 条', page2.messages.length === 20, String(page2.messages.length));
const hitsAfter = await hotcacheHits();
check('热缓存命中指标增长', hitsAfter > hitsBefore, hitsBefore + ' -> ' + hitsAfter);

ws.close();
console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
