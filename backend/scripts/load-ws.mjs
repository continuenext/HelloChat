/**
 * WebSocket 消息基线压测
 * - 两个用户、一个会话，窗口并发发送 N 条消息
 * - 统计 ACK 延迟 p50/p95/p99、TPS、接收端 PUSH 数量
 * 默认指向第二个实例(8082/8083)，便于用高限流配置压测。
 * 用法：COUNT=400 CONCURRENCY=20 node scripts/load-ws.mjs
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8082';
const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:8083/ws';
const COUNT = Number(process.env.COUNT || 400);
const CONCURRENCY = Number(process.env.CONCURRENCY || 20);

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
    { username: name, password: 'loadpass123', nickname: name });
  const me = await api('GET', '/users/me', data.accessToken);
  return { token: data.accessToken, id: me.id, name };
}

function connect(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL + '?token=' + encodeURIComponent(token));
    const timer = setTimeout(() => reject(new Error('ws connect timeout')), 6000);
    ws.onmessage = (event) => {
      let frame;
      try { frame = JSON.parse(event.data); } catch { return; }
      if (frame.type === 'CONNECTED') {
        clearTimeout(timer);
        resolve(ws);
      }
    };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('ws connect error')); };
  });
}

const suffix = Date.now();
const A = await register('load_a_' + suffix);
const B = await register('load_b_' + suffix);

await api('POST', '/friends/requests', A.token, { toUserId: B.id, message: 'load' });
const incoming = await api('GET', '/friends/requests', B.token);
const request = incoming.find((r) => String(r.fromUser.id) === String(A.id));
await api('POST', '/friends/requests/' + request.id + '/accept', B.token);
const conversation = await api('POST', '/conversations/single', A.token, { peerUserId: B.id });
const cid = conversation.conversationId;

const sender = await connect(A.token);
const receiver = await connect(B.token);
let received = 0;
receiver.onmessage = (event) => {
  try {
    const frame = JSON.parse(event.data);
    if (frame.type === 'PUSH') received += 1;
  } catch { /* ignore */ }
};

const pending = new Map();
const latencies = [];
let sent = 0;
const start = Date.now();

sender.onmessage = (event) => {
  let frame;
  try { frame = JSON.parse(event.data); } catch { return; }
  if (frame.type === 'ACK') {
    const at = pending.get(frame.clientMsgId);
    if (at != null) {
      pending.delete(frame.clientMsgId);
      latencies.push(Date.now() - at);
    }
  }
};

let index = 0;
async function worker() {
  while (index < COUNT) {
    const current = index;
    index += 1;
    pending.set('load_' + suffix + '_' + current, Date.now());
    sender.send(JSON.stringify({
      type: 'SEND', conversationId: cid, clientMsgId: 'load_' + suffix + '_' + current,
      contentType: 'TEXT', content: 'load-message-' + current
    }));
    sent += 1;
    // 背压：等待在途 ACK 数量低于并发窗口
    while (pending.size >= CONCURRENCY) {
      await new Promise((r) => setTimeout(r, 2));
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
const deadline = Date.now() + 20000;
while (pending.size > 0 && Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 20));
}
await new Promise((r) => setTimeout(r, 500));

const elapsed = (Date.now() - start) / 1000;
const acked = latencies.length;
latencies.sort((a, b) => a - b);
const percentile = (p) => latencies.length
  ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))]
  : 0;

console.log('========== 压测结果 ==========');
console.log('发送(窗口并发生成): ' + sent);
console.log('ACK 成功: ' + acked);
console.log('接收端 PUSH: ' + received);
console.log('耗时: ' + elapsed.toFixed(2) + ' s');
console.log('ACK TPS: ' + (acked / elapsed).toFixed(1) + ' msg/s');
console.log('延迟 p50: ' + percentile(0.50) + ' ms');
console.log('延迟 p95: ' + percentile(0.95) + ' ms');
console.log('延迟 p99: ' + percentile(0.99) + ' ms');
console.log('未 ACK: ' + (COUNT - acked));

sender.close();
receiver.close();
process.exit(pending.size > 0 ? 1 : 0);
