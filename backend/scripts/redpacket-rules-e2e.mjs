/**
 * 红包业务规则 E2E：
 * - 群红包个数不能超过成员数
 * - 禁止发送者领取自己的红包
 * - 发红包后加入群的成员不能领取（发送时成员快照）
 * - 单聊只能发普通红包，且个数必须为 1
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8080';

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
    { username: name, password: 'rulespass123', nickname: name });
  if (res.json?.code !== 0) throw new Error('register failed: ' + JSON.stringify(res.json));
  const token = res.json.data.accessToken;
  const me = await api('GET', '/users/me', token);
  return { token, id: me.json.data.id, name };
}

async function befriend(a, b) {
  await api('POST', '/friends/requests', a.token, { toUserId: b.id, message: 'rules test' });
  const incoming = await api('GET', '/friends/requests', b.token);
  const request = incoming.json.data.find((r) => String(r.fromUser.id) === String(a.id));
  if (!request) throw new Error('friend request missing');
  await api('POST', '/friends/requests/' + request.id + '/accept', b.token);
}

async function waitFor(fn, timeout = 12000, interval = 300) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await fn();
    if (value) return value;
    await sleep(interval);
  }
  return null;
}

const suffix = Date.now();
const A = await register('rules_a_' + suffix);
const B = await register('rules_b_' + suffix);
const C = await register('rules_c_' + suffix);

try {
  await befriend(A, B);
  await befriend(A, C);

  const group = await api('POST', '/groups', A.token, {
    name: '红包规则测试群', memberIds: [B.id]
  });
  check('创建群聊', group.json?.code === 0, JSON.stringify(group.json?.message));
  const groupId = group.json.data.id;
  const groupCid = group.json.data.conversationId;

  await api('POST', '/wallet/recharge', A.token, {
    amountCents: 1000, clientRequestId: 'rules_recharge_' + suffix
  });

  const tooMany = await api('POST', '/redpackets', A.token, {
    conversationId: groupCid,
    type: 'LUCKY',
    totalAmountCents: 300,
    count: 3,
    blessing: '超过群成员数',
    clientRequestId: 'too_many_' + suffix
  });
  check('群红包个数不能超过成员数',
    tooMany.status === 400 && String(tooMany.json?.message || '').includes('成员数'),
    'status=' + tooMany.status + ', message=' + tooMany.json?.message);

  const created = await api('POST', '/redpackets', A.token, {
    conversationId: groupCid,
    type: 'LUCKY',
    totalAmountCents: 100,
    count: 1,
    blessing: '快照规则',
    clientRequestId: 'snapshot_' + suffix
  });
  check('创建群红包成功', created.json?.code === 0, JSON.stringify(created.json?.message));
  const packetId = created.json.data.id;

  const selfClaim = await api('POST', '/redpackets/' + packetId + '/claim', A.token);
  check('发送者不能领自己的红包',
    selfClaim.status === 403 && String(selfClaim.json?.message || '').includes('自己'),
    'status=' + selfClaim.status + ', message=' + selfClaim.json?.message);

  await new Promise((r) => setTimeout(r, 50));
  const invite = await api('POST', '/groups/' + groupId + '/members', A.token, {
    memberIds: [C.id]
  });
  check('发红包后邀请新成员', invite.json?.code === 0, JSON.stringify(invite.json?.message));

  const lateClaim = await api('POST', '/redpackets/' + packetId + '/claim', C.token);
  check('发红包后加入的成员不能领取',
    lateClaim.status === 403 && String(lateClaim.json?.message || '').includes('加入'),
    'status=' + lateClaim.status + ', message=' + lateClaim.json?.message);

  const normalClaim = await api('POST', '/redpackets/' + packetId + '/claim', B.token);
  check('发送时已在群内的成员可以领取',
    normalClaim.json?.code === 0, JSON.stringify(normalClaim.json?.message));

  const credited = await waitFor(async () => {
    const wallet = await api('GET', '/wallet', B.token);
    return Number(wallet.json?.data?.balanceCents) === 100;
  });
  check('原群成员钱包到账', Boolean(credited));

  const single = await api('POST', '/conversations/single', A.token, { peerUserId: B.id });
  check('创建单聊会话', single.json?.code === 0);
  const singleCid = single.json.data.conversationId;

  const singleLucky = await api('POST', '/redpackets', A.token, {
    conversationId: singleCid,
    type: 'LUCKY',
    totalAmountCents: 100,
    count: 1,
    blessing: '单聊拼手气',
    clientRequestId: 'single_lucky_' + suffix
  });
  check('单聊不能发拼手气红包',
    singleLucky.status === 400 && String(singleLucky.json?.message || '').includes('普通红包'),
    'status=' + singleLucky.status + ', message=' + singleLucky.json?.message);

  const singleCount = await api('POST', '/redpackets', A.token, {
    conversationId: singleCid,
    type: 'NORMAL',
    totalAmountCents: 100,
    count: 2,
    blessing: '单聊多个',
    clientRequestId: 'single_count_' + suffix
  });
  check('单聊红包个数必须为 1',
    singleCount.status === 400 && String(singleCount.json?.message || '').includes('个数'),
    'status=' + singleCount.status + ', message=' + singleCount.json?.message);

  const singleOk = await api('POST', '/redpackets', A.token, {
    conversationId: singleCid,
    type: 'NORMAL',
    totalAmountCents: 100,
    count: 1,
    blessing: '单聊普通红包',
    clientRequestId: 'single_ok_' + suffix
  });
  check('单聊普通红包创建成功', singleOk.json?.code === 0, JSON.stringify(singleOk.json?.message));
  const singlePacketId = singleOk.json.data.id;

  const singleSelf = await api('POST', '/redpackets/' + singlePacketId + '/claim', A.token);
  check('单聊发送者不能领取',
    singleSelf.status === 403 && String(singleSelf.json?.message || '').includes('自己'));

  const singleClaim = await api('POST', '/redpackets/' + singlePacketId + '/claim', B.token);
  check('单聊接收者可以领取', singleClaim.json?.code === 0, JSON.stringify(singleClaim.json?.message));
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
