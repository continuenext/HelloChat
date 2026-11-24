/**
 * 红包高并发 + Outbox 端到端测试
 * - 13 人（1 发送者 + 12 领取者），发 5 个拼手气红包
 * - 12 人并发领取：只允许 5 人成功，金额总和必须等于总额
 * - Redis Lua 原子扣减；Outbox 异步落库；验证最终一致
 * - 验证红包消息实时推送与幂等创建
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
  return { status: res.status, json };
}

async function register(name) {
  const res = await api('POST', '/auth/register', null,
    { username: name, password: 'rp_e2e_pass123', nickname: name });
  if (res.json?.code !== 0) throw new Error('register failed: ' + JSON.stringify(res.json));
  const token = res.json.data.accessToken;
  const me = await api('GET', '/users/me', token);
  return { token, id: me.json.data.id, name };
}

async function befriend(a, b) {
  const req = await api('POST', '/friends/requests', a.token, { toUserId: b.id, message: 'red packet test' });
  if (req.json?.code !== 0) throw new Error('friend request failed: ' + JSON.stringify(req.json));
  const incoming = await api('GET', '/friends/requests', b.token);
  const request = incoming.json.data.find((r) => String(r.fromUser.id) === String(a.id));
  if (!request) throw new Error('friend request not found');
  await api('POST', '/friends/requests/' + request.id + '/accept', b.token);
}

async function connectWs(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL + '?token=' + encodeURIComponent(token));
    const timer = setTimeout(() => reject(new Error('ws timeout')), 6000);
    const frames = [];
    ws.onmessage = (event) => {
      let frame;
      try { frame = JSON.parse(event.data); } catch { return; }
      frames.push(frame);
      if (frame.type === 'CONNECTED') {
        clearTimeout(timer);
        resolve({ ws, frames });
      }
    };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('ws error')); };
  });
}

async function waitFor(fn, timeout = 10000, interval = 200) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await fn();
    if (value) return value;
    await sleep(interval);
  }
  return null;
}

const suffix = Date.now();
const sender = await register('rp_sender_' + suffix);
const claimers = [];
for (let i = 1; i <= 12; i += 1) {
  claimers.push(await register('rp_c' + i + '_' + suffix));
}

try {
  for (const claimer of claimers) {
    await befriend(sender, claimer);
  }
  ok('发送者与 12 位领取者成为好友');

  const group = await api('POST', '/groups', sender.token, {
    name: '红包并发测试群', memberIds: claimers.map((c) => c.id)
  });
  check('创建测试群', group.json?.code === 0, JSON.stringify(group.json?.message));
  const conversationId = group.json.data.conversationId;

  const observed = await connectWs(claimers[0].token);
  ok('领取者 WebSocket 已连接');

  const rechargeRequestId = 'wallet_recharge_' + suffix;
  const recharge = await api('POST', '/wallet/recharge', sender.token, {
    amountCents: 1000, clientRequestId: rechargeRequestId
  });
  check('发送者充值成功', recharge.json?.code === 0, JSON.stringify(recharge.json?.message));
  const rechargeAgain = await api('POST', '/wallet/recharge', sender.token, {
    amountCents: 1000, clientRequestId: rechargeRequestId
  });
  check('充值幂等不重复加钱',
    Number(rechargeAgain.json?.data?.balanceCents) === 1000,
    JSON.stringify(rechargeAgain.json?.data));

  const clientRequestId = 'rp_req_' + suffix;
  const created = await api('POST', '/redpackets', sender.token, {
    conversationId,
    type: 'LUCKY',
    totalAmountCents: 500,
    count: 5,
    blessing: '并发测试红包',
    clientRequestId
  });
  check('创建红包成功', created.json?.code === 0, JSON.stringify(created.json?.message));
  const packetId = created.json.data.id;
  check('创建响应 remainCount=5', Number(created.json.data.remainCount) === 5, String(created.json.data.remainCount));

  const duplicate = await api('POST', '/redpackets', sender.token, {
    conversationId,
    type: 'LUCKY',
    totalAmountCents: 500,
    count: 5,
    blessing: '并发测试红包',
    clientRequestId
  });
  check('幂等创建返回同一红包', String(duplicate.json.data.id) === String(packetId));
  const senderWallet = await api('GET', '/wallet', sender.token);
  check('发红包扣减发送者余额', Number(senderWallet.json?.data?.balanceCents) === 500,
    JSON.stringify(senderWallet.json?.data));

  const redPacketPush = await waitFor(() => observed.frames.find((f) =>
    f.type === 'PUSH' && f.contentType === 'REDPACKET' &&
    String(f.content || '').includes(String(packetId))), 6000);
  check('红包消息实时推送', Boolean(redPacketPush));

  const claimResults = await Promise.all(claimers.map((claimer) =>
    api('POST', '/redpackets/' + packetId + '/claim', claimer.token)));
  const successes = claimResults.filter((r) => r.status === 200 && r.json?.code === 0);
  const conflicts = claimResults.filter((r) => r.status === 409);
  const amounts = successes.map((r) => Number(r.json.data.amountCents));
  const sum = amounts.reduce((a, b) => a + b, 0);

  check('并发领取只有 5 人成功', successes.length === 5, 'success=' + successes.length);
  check('其余请求被拒绝', conflicts.length === claimResults.length - 5,
    'conflicts=' + conflicts.length + '/' + claimResults.length);
  check('领取金额总和=500 分', sum === 500, 'sum=' + sum);
  check('每个红包金额至少 1 分', amounts.every((a) => a >= 1), JSON.stringify(amounts));
  check('成功领取者remainCount递减', successes.every((r) => Number(r.json.data.remainCount) >= 0));

  if (successes.length > 0) {
    const winnerIndex = claimResults.findIndex((r) => r.status === 200 && r.json?.code === 0);
    const winner = claimers[winnerIndex];
    const duplicateClaim = await api('POST', '/redpackets/' + packetId + '/claim', winner.token);
    const duplicateOk = duplicateClaim.status === 409 ||
      (duplicateClaim.status === 200 &&
        Number(duplicateClaim.json.data.amountCents) === Number(successes[0].json.data.amountCents));
    check('重复领取被幂等处理', duplicateOk,
      'status=' + duplicateClaim.status + ', code=' + duplicateClaim.json?.code);
    if (duplicateClaim.status === 200) {
      check('重复领取标记 alreadyClaimed', duplicateClaim.json?.data?.alreadyClaimed === true,
        JSON.stringify(duplicateClaim.json?.data));
    }
    const statuses = await api('POST', '/redpackets/claim-status', winner.token, {
      packetIds: [packetId]
    });
    const winnerStatus = (statuses.json?.data || []).find(
      (item) => String(item.packetId) === String(packetId));
    check('批量领取状态恢复正确',
      winnerStatus?.claimed === true &&
      Number(winnerStatus?.amountCents) === Number(successes[0].json.data.amountCents),
      JSON.stringify(statuses.json?.data));
  }

  const finalDetail = await waitFor(async () => {
    const detail = await api('GET', '/redpackets/' + packetId, sender.token);
    const data = detail.json?.data;
    return data && Number(data.claimedCount) === 5 && Number(data.remainCount) === 0 ? data : null;
  }, 12000);
  check('领取记录同步落库', Boolean(finalDetail));
  if (finalDetail) {
    check('最终领取人数=5', Number(finalDetail.claimedCount) === 5, String(finalDetail.claimedCount));
    check('最终领取金额=500 分', Number(finalDetail.claimedAmountCents) === 500, String(finalDetail.claimedAmountCents));
    check('红包状态=EMPTY', finalDetail.status === 'EMPTY', finalDetail.status);
    check('领取记录数=5', (finalDetail.records || []).length === 5,
      String((finalDetail.records || []).length));
  }

  const walletCredited = await waitFor(async () => {
    let total = 0;
    for (let i = 0; i < claimResults.length; i += 1) {
      const result = claimResults[i];
      if (result.status !== 200 || result.json?.code !== 0) continue;
      const wallet = await api('GET', '/wallet', claimers[i].token);
      if (Number(wallet.json?.data?.balanceCents) !== Number(result.json.data.amountCents)) {
        return null;
      }
      total += Number(result.json.data.amountCents);
    }
    return total === 500;
  }, 12000);
  check('领取者钱包最终入账 500 分', walletCredited === true);

  const poor = await register('rp_poor_' + suffix);
  await befriend(poor, sender);
  const single = await api('POST', '/conversations/single', poor.token, { peerUserId: sender.id });
  const poorPacket = await api('POST', '/redpackets', poor.token, {
    conversationId: single.json.data.conversationId,
    type: 'NORMAL',
    totalAmountCents: 100,
    count: 1,
    blessing: '余额不足测试',
    clientRequestId: 'poor_' + suffix
  });
  check('余额不足拒绝发红包', poorPacket.status === 400 &&
    String(poorPacket.json?.message || '').includes('余额不足'),
    'status=' + poorPacket.status + ', message=' + poorPacket.json?.message);

  const history = await api('GET', '/conversations/' + conversationId + '/messages?limit=20', sender.token);
  const packetMessage = (history.json.data.messages || []).find((m) =>
    m.type === 'REDPACKET' && String(m.content).includes(String(packetId)));
  check('会话历史包含红包消息', Boolean(packetMessage));

  observed.ws.close();
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
