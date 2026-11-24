/**
 * 群聊补全 E2E：入群审批、邀请链接/二维码、全员禁言、单人禁言
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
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

async function register(name) {
  const res = await api('POST', '/auth/register', null,
    { username: name, password: 'grpgap123', nickname: name });
  if (res.json?.code !== 0) throw new Error('register failed: ' + JSON.stringify(res.json));
  const token = res.json.data.accessToken;
  const me = await api('GET', '/users/me', token);
  return { token, id: String(me.json.data.id), name };
}

async function befriend(a, b) {
  await api('POST', '/friends/requests', a.token, { toUserId: b.id, message: 'group gap test' });
  const incoming = await api('GET', '/friends/requests', b.token);
  const request = incoming.json.data.find((item) => String(item.fromUser.id) === String(a.id));
  await api('POST', '/friends/requests/' + request.id + '/accept', b.token);
}

async function waitUntil(fn, timeout = 4000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(120);
  }
  return false;
}

async function sendGroup(chat, token, tag) {
  return api('POST', '/conversations/' + chat.conversationId + '/messages', token, {
    clientMsgId: tag + '_' + Date.now().toString(36),
    contentType: 'TEXT',
    content: '消息 ' + tag
  });
}

const suffix = Date.now();
const A = await register('gap_a_' + suffix);
const B = await register('gap_b_' + suffix);
const C = await register('gap_c_' + suffix);
const D = await register('gap_d_' + suffix);
const E = await register('gap_e_' + suffix);

try {
  await befriend(A, B);
  ok('A/B 成为好友');

  const created = await api('POST', '/groups', A.token,
    { name: '群补全测试', memberIds: [B.id], joinMode: 'APPROVAL' });
  const group = created.json?.data || {};
  const gid = String(group.id);
  check('创建审批制群', created.json?.code === 0 && group.joinMode === 'APPROVAL',
    JSON.stringify(created.json));

  const role = await api('PATCH', '/groups/' + gid + '/members/' + B.id + '/role', A.token,
    { role: 'ADMIN' });
  check('设置 B 为管理员', role.json?.code === 0);

  console.log('== 入群审批 ==');
  const cRequest = await api('POST', '/groups/' + gid + '/join-requests', C.token,
    { message: '想加入群聊' });
  check('C 提交入群申请', cRequest.json?.data?.result === 'PENDING',
    JSON.stringify(cRequest.json));
  const notified = await waitUntil(async () => {
    const notices = await api('GET', '/notifications', B.token);
    return (notices.json?.data || []).some((notice) => notice.type === 'GROUP_JOIN_REQUEST');
  });
  check('管理员收到入群申请通知', notified);

  const requests = await api('GET', '/groups/' + gid + '/join-requests', A.token);
  const cApply = (requests.json?.data || []).find((item) => String(item.userId) === C.id);
  check('待审批列表包含 C', Boolean(cApply), JSON.stringify(requests.json));
  const approved = await api('POST',
    '/groups/' + gid + '/join-requests/' + cApply.id + '/approve', A.token);
  check('审批通过', approved.json?.data?.result === 'APPROVED', JSON.stringify(approved.json));
  const cGroups = await api('GET', '/groups', C.token);
  check('C 加入后群列表可见', (cGroups.json?.data || []).some((item) => String(item.id) === gid));
  const cSend = await sendGroup(group, C.token, 'c_join');
  check('C 加入后可发群消息', cSend.json?.code === 0, JSON.stringify(cSend.json));

  const dRequest = await api('POST', '/groups/' + gid + '/join-requests', D.token,
    { message: '请让我加入' });
  const pendingD = dRequest.json?.data?.requestId;
  const rejected = await api('POST',
    '/groups/' + gid + '/join-requests/' + pendingD + '/reject', B.token);
  check('管理员拒绝申请', rejected.json?.data?.result === 'REJECTED', JSON.stringify(rejected.json));
  const dGroups = await api('GET', '/groups', D.token);
  check('被拒绝后 D 不在群列表',
    !(dGroups.json?.data || []).some((item) => String(item.id) === gid));

  console.log('== 邀请链接/二维码 ==');
  const invite = await api('POST', '/groups/' + gid + '/invites', A.token,
    { expireHours: 1, maxUses: 5 });
  const inviteData = invite.json?.data || {};
  check('生成邀请链接', Boolean(inviteData.code && inviteData.url), JSON.stringify(invite.json));
  check('生成二维码 data URL',
    String(inviteData.qrDataUrl || '').startsWith('data:image/png;base64,'),
    String(inviteData.qrDataUrl || '').slice(0, 40));

  const preview = await api('GET', '/groups/invites/' + inviteData.code, D.token);
  check('非成员可预览群信息',
    preview.json?.data?.member === false && String(preview.json?.data?.groupId) === gid,
    JSON.stringify(preview.json));
  check('预览不泄露成员列表', preview.json?.data && preview.json.data.members === undefined);
  const joinViaCode = await api('POST', '/groups/invites/' + inviteData.code + '/join', D.token, {});
  check('审批制邀请进入待审批', joinViaCode.json?.data?.result === 'PENDING',
    JSON.stringify(joinViaCode.json));
  const approveD = await api('POST',
    '/groups/' + gid + '/join-requests/' + joinViaCode.json.data.requestId + '/approve', A.token);
  check('审批邀请申请通过', approveD.json?.data?.result === 'APPROVED');

  await api('PATCH', '/groups/' + gid, A.token, { joinMode: 'FREE' });
  const freeInvite = await api('POST', '/groups/' + gid + '/invites', A.token,
    { expireHours: 1, maxUses: 2 });
  const freeJoin = await api('POST',
    '/groups/invites/' + freeInvite.json.data.code + '/join', E.token, {});
  check('FREE 模式邀请直接加入', freeJoin.json?.data?.result === 'JOINED',
    JSON.stringify(freeJoin.json));
  const eGroups = await api('GET', '/groups', E.token);
  check('FREE 加入后群列表可见',
    (eGroups.json?.data || []).some((item) => String(item.id) === gid));

  const badInvite = await api('GET', '/groups/invites/not-a-real-code', C.token);
  check('无效邀请码被拒绝', badInvite.status === 404, String(badInvite.status));

  console.log('== 禁言 ==');
  const muteAll = await api('PATCH', '/groups/' + gid, A.token, { muteAll: true });
  check('开启全员禁言', muteAll.json?.data?.muteAll === true, JSON.stringify(muteAll.json?.data));
  const cMuted = await sendGroup(group, C.token, 'c_muted_all');
  check('普通成员全员禁言时不能发', cMuted.status === 403, String(cMuted.status));
  const bAdminSend = await sendGroup(group, B.token, 'b_muted_all');
  check('管理员不受全员禁言影响', bAdminSend.json?.code === 0, JSON.stringify(bAdminSend.json));
  await api('PATCH', '/groups/' + gid, A.token, { muteAll: false });

  const muteC = await api('POST', '/groups/' + gid + '/members/' + C.id + '/mute', A.token,
    { durationSeconds: 60 });
  check('单人禁言成功', muteC.json?.code === 0, JSON.stringify(muteC.json));
  const cMutedSingle = await sendGroup(group, C.token, 'c_muted_single');
  check('被禁言成员不能发', cMutedSingle.status === 403, String(cMutedSingle.status));
  const cDetail = await api('GET', '/groups/' + gid, C.token);
  check('群详情返回本人禁言到期时间', Boolean(cDetail.json?.data?.myMuteUntil),
    JSON.stringify(cDetail.json?.data));
  const unmuteC = await api('DELETE', '/groups/' + gid + '/members/' + C.id + '/mute', A.token);
  check('解除禁言成功', unmuteC.json?.code === 0);
  const cAfter = await sendGroup(group, C.token, 'c_after_unmute');
  check('解除禁言后恢复发送', cAfter.json?.code === 0, JSON.stringify(cAfter.json));
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
