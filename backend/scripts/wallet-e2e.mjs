/**
 * 钱包退款与对账端到端测试：
 * - 充值、发红包扣款、领取入账
 * - 手动把红包过期时间改成过去，等待过期任务退款
 * - 校验钱包流水与对账 SQL 不变量
 *
 * 依赖本机 Docker MySQL：hellochat-mysql（可用 MYSQL_CONTAINER 覆盖）
 */
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const MYSQL_CONTAINER = process.env.MYSQL_CONTAINER || 'hellochat-mysql';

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
    { username: name, password: 'walletpass123', nickname: name });
  if (res.json?.code !== 0) throw new Error('register failed: ' + JSON.stringify(res.json));
  const token = res.json.data.accessToken;
  const me = await api('GET', '/users/me', token);
  return { token, id: me.json.data.id, name };
}

async function befriend(a, b) {
  await api('POST', '/friends/requests', a.token, { toUserId: b.id, message: 'wallet test' });
  const incoming = await api('GET', '/friends/requests', b.token);
  const request = incoming.json.data.find((r) => String(r.fromUser.id) === String(a.id));
  await api('POST', '/friends/requests/' + request.id + '/accept', b.token);
}

async function waitFor(fn, timeout = 90000, interval = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await fn();
    if (value) return value;
    await sleep(interval);
  }
  return null;
}

function mysql(sql) {
  return execFileSync('docker', [
    'exec', MYSQL_CONTAINER, 'mysql', '-N', '-B',
    '-uhellochat', '-phellochat123', 'hellochat', '-e', sql
  ], { encoding: 'utf8' }).trim();
}

const suffix = Date.now();
const sender = await register('wallet_sender_' + suffix);
const claimer = await register('wallet_claimer_' + suffix);
try {
  await befriend(sender, claimer);
  const group = await api('POST', '/groups', sender.token, {
    name: '钱包退款测试群', memberIds: [claimer.id]
  });
  check('创建测试群', group.json?.code === 0, JSON.stringify(group.json?.message));
  const conversationId = group.json.data.conversationId;

  const recharge = await api('POST', '/wallet/recharge', sender.token, {
    amountCents: 1000, clientRequestId: 'wr_' + suffix
  });
  check('充值 1000 分', Number(recharge.json?.data?.balanceCents) === 1000);
  const initialWallet = await api('GET', '/wallet', sender.token);
  check('充值后余额正确', Number(initialWallet.json?.data?.balanceCents) === 1000);
  const initialLedger = await api('GET', '/wallet/ledger?limit=20', sender.token);
  check('充值产生流水',
    (initialLedger.json?.data?.entries || []).some((e) => e.bizType === 'RECHARGE'));

  const created = await api('POST', '/redpackets', sender.token, {
    conversationId,
    type: 'LUCKY',
    totalAmountCents: 300,
    count: 2,
    blessing: '退款测试',
    clientRequestId: 'refund_' + suffix
  });
  check('创建红包成功', created.json?.code === 0, JSON.stringify(created.json?.message));
  const packetId = created.json.data.id;
  const afterCreate = await api('GET', '/wallet', sender.token);
  check('创建红包扣款 300 分', Number(afterCreate.json?.data?.balanceCents) === 700,
    JSON.stringify(afterCreate.json?.data));

  const claim = await api('POST', '/redpackets/' + packetId + '/claim', claimer.token);
  check('领取红包成功', claim.json?.code === 0, JSON.stringify(claim.json?.message));
  const claimedAmount = Number(claim.json?.data?.amountCents || 0);

  const credited = await waitFor(async () => {
    const wallet = await api('GET', '/wallet', claimer.token);
    return Number(wallet.json?.data?.balanceCents) === claimedAmount;
  }, 15000, 500);
  check('领取金额入账领取者钱包', Boolean(credited), 'claimed=' + claimedAmount);

  // 把过期时间改到过去，触发真实过期任务
  mysql('UPDATE hc_red_packet SET expire_at = DATE_SUB(NOW(), INTERVAL 1 SECOND) WHERE id = ' + packetId + ';');
  const expiredDetail = await waitFor(async () => {
    const detail = await api('GET', '/redpackets/' + packetId, sender.token);
    return detail.json?.data?.status === 'EXPIRED' ? detail.json.data : null;
  }, 90000);
  check('红包被过期任务置为 EXPIRED', Boolean(expiredDetail));
  if (expiredDetail) {
    const expectedRefund = 300 - claimedAmount;
    check('退款金额正确', Number(expiredDetail.refundAmountCents) === expectedRefund,
      'refund=' + expiredDetail.refundAmountCents + ', expected=' + expectedRefund);
    check('退款后剩余金额归零', Number(expiredDetail.remainAmountCents) === 0);
    check('退款后剩余个数归零', Number(expiredDetail.remainCount) === 0);
  }

  const finalSender = await api('GET', '/wallet', sender.token);
  const expectedSender = 1000 - claimedAmount;
  check('发送者余额=初始-已领取', Number(finalSender.json?.data?.balanceCents) === expectedSender,
    JSON.stringify(finalSender.json?.data) + ', expected=' + expectedSender);
  const finalClaimer = await api('GET', '/wallet', claimer.token);
  check('资金守恒：发送者+领取者=1000',
    Number(finalSender.json?.data?.balanceCents) + Number(finalClaimer.json?.data?.balanceCents) === 1000);

  const senderLedger = await api('GET', '/wallet/ledger?limit=20', sender.token);
  const types = (senderLedger.json?.data?.entries || []).map((e) => e.bizType);
  check('发送者流水含创建/退款', types.includes('RED_PACKET_CREATE') && types.includes('RED_PACKET_REFUND'),
    JSON.stringify(types));
  const claimerLedger = await api('GET', '/wallet/ledger?limit=20', claimer.token);
  check('领取者流水含领取入账',
    (claimerLedger.json?.data?.entries || []).some((e) => e.bizType === 'RED_PACKET_CLAIM'));

  const balanceMismatch = Number(mysql(
    "SELECT COUNT(*) FROM (SELECT w.user_id FROM hc_wallet w LEFT JOIN hc_wallet_ledger l ON l.user_id = w.user_id GROUP BY w.user_id, w.balance HAVING w.balance <> COALESCE(SUM(CASE WHEN l.direction='IN' THEN l.amount ELSE -l.amount END),0)) t;"
  ));
  check('对账：钱包余额=流水累计', balanceMismatch === 0, 'mismatch=' + balanceMismatch);
  const packetMismatch = Number(mysql(
    "SELECT COUNT(*) FROM (SELECT p.id FROM hc_red_packet p LEFT JOIN hc_red_packet_record r ON r.packet_id=p.id WHERE p.funded=1 GROUP BY p.id,p.total_amount,p.remain_amount,p.refund_amount HAVING p.total_amount <> COALESCE(SUM(r.amount),0)+p.remain_amount+p.refund_amount) t;"
  ));
  check('对账：红包总额=领取+剩余+退款', packetMismatch === 0, 'mismatch=' + packetMismatch);
  const uncredited = Number(mysql(
    "SELECT COUNT(*) FROM hc_red_packet_record r JOIN hc_red_packet p ON p.id=r.packet_id AND p.funded=1 LEFT JOIN hc_wallet_ledger l ON l.idempotency_key=CONCAT('RP_CLAIM:',r.packet_id,':',r.user_id) WHERE l.id IS NULL;"
  ));
  check('对账：领取记录已入账', uncredited === 0, 'uncredited=' + uncredited);

  // 并发扣款：余额 100 分，同时发 5 个 50 分红包，只允许 2 个成功
  const poor = await register('wallet_poor_' + suffix);
  await befriend(poor, claimer);
  const poorGroup = await api('POST', '/groups', poor.token, {
    name: '钱包并发扣款测试群', memberIds: [claimer.id]
  });
  check('创建并发扣款测试群', poorGroup.json?.code === 0);
  const poorConversation = poorGroup.json.data.conversationId;
  await api('POST', '/wallet/recharge', poor.token, {
    amountCents: 100, clientRequestId: 'poor_recharge_' + suffix
  });
  const concurrentCreates = await Promise.all(Array.from({ length: 5 }, (_, i) =>
    api('POST', '/redpackets', poor.token, {
      conversationId: poorConversation,
      type: 'NORMAL',
      totalAmountCents: 50,
      count: 1,
      blessing: '并发扣款 ' + i,
      clientRequestId: 'poor_rp_' + suffix + '_' + i
    })));
  const createSuccesses = concurrentCreates.filter((r) => r.json?.code === 0).length;
  check('并发扣款只允许余额足够的 2 个成功', createSuccesses === 2,
    'success=' + createSuccesses);
  const poorWallet = await api('GET', '/wallet', poor.token);
  check('并发扣款后余额为 0 且不为负',
    Number(poorWallet.json?.data?.balanceCents) === 0,
    JSON.stringify(poorWallet.json?.data));
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
