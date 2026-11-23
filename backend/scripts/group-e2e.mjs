/**
 * M2 群聊 + 通知端到端测试
 * 覆盖：建群、群邀请通知、群消息实时推送、未读/已读、加人、角色、移除成员、退群限制、通知中心
 * 运行：node scripts/group-e2e.mjs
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
  const res = await fetch(BASE + '/api/v1' + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body)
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
  send(frame) { this.ws.send(JSON.stringify(frame)); }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

async function connect(token) {
  const client = new WsClient(token);
  await client.waitFor((f) => f.type === 'CONNECTED');
  return client;
}

async function register(name) {
  const res = await api('POST', '/auth/register', null,
    { username: name, password: 'grppass123', nickname: name });
  if (res.json?.code !== 0) throw new Error('register failed: ' + JSON.stringify(res.json));
  const token = res.json.data.accessToken;
  const me = await api('GET', '/users/me', token);
  return { token, id: me.json.data.id, name };
}

async function befriend(a, b) {
  await api('POST', '/friends/requests', a.token, { toUserId: b.id, message: 'group test' });
  const incoming = await api('GET', '/friends/requests', b.token);
  const request = incoming.json.data.find((r) => String(r.fromUser.id) === String(a.id));
  await api('POST', '/friends/requests/' + request.id + '/accept', b.token);
}

const suffix = Date.now();
const A = await register('grp_a_' + suffix);
const B = await register('grp_b_' + suffix);
const C = await register('grp_c_' + suffix);
const D = await register('grp_d_' + suffix);

try {
  console.log('== 准备好友关系 ==');
  await befriend(A, B);
  await befriend(A, C);
  await befriend(A, D);
  ok('A 与 B/C/D 成为好友');

  const wsB = await connect(B.token);
  const wsC = await connect(C.token);
  ok('B/C WebSocket 连接');

  console.log('== 创建群聊 ==');
  const created = await api('POST', '/groups', A.token,
    { name: 'E2E 群聊', memberIds: [B.id, C.id] });
  check('创建群聊成功', created.json?.code === 0, JSON.stringify(created.json?.message));
  const group = created.json.data;
  const groupId = group.id;
  const cid = group.conversationId;
  check('群成员数量=3', Number(group.memberCount) === 3, String(group.memberCount));
  check('创建者是群主', group.myRole === 'OWNER', group.myRole);

  const notifyB = await wsB.waitFor((f) => f.type === 'NOTIFY' && f.notifyType === 'GROUP_INVITE');
  const notifyC = await wsC.waitFor((f) => f.type === 'NOTIFY' && f.notifyType === 'GROUP_INVITE');
  check('B 收到实时群邀请通知', notifyB.content.includes('E2E 群聊'), notifyB.content);
  check('C 收到实时群邀请通知', notifyC.content.includes('E2E 群聊'), notifyC.content);

  const groupsB = await api('GET', '/groups', B.token);
  const groupForB = groupsB.json.data.find((g) => String(g.id) === String(groupId));
  check('B 群列表包含新群', Boolean(groupForB));
  check('B 的群角色=MEMBER', groupForB?.myRole === 'MEMBER');

  const convB = await api('GET', '/conversations', B.token);
  const groupConv = convB.json.data.find((c) => String(c.conversationId) === String(cid));
  check('B 会话列表出现群会话', Boolean(groupConv));
  check('群会话类型=GROUP', groupConv?.type === 'GROUP', groupConv?.type);
  check('群会话名称正确', groupConv?.name === 'E2E 群聊', groupConv?.name);
  check('群会话成员数=3', Number(groupConv?.memberCount) === 3, String(groupConv?.memberCount));

  console.log('== 群消息 ==');
  const wsA = await connect(A.token);
  const msg1 = '群消息一号';
  wsA.send({ type: 'SEND', conversationId: cid, clientMsgId: 'g1_' + suffix, contentType: 'TEXT', content: msg1 });
  const ack1 = await wsA.waitFor((f) => f.type === 'ACK' && f.clientMsgId === 'g1_' + suffix);
  check('群消息 ACK seq=1', String(ack1.seq) === '1', String(ack1.seq));
  const pushB1 = await wsB.waitFor((f) => f.type === 'PUSH' && f.content === msg1);
  const pushC1 = await wsC.waitFor((f) => f.type === 'PUSH' && f.content === msg1);
  check('B 收到群消息推送', pushB1.senderId === A.id);
  check('C 收到群消息推送', pushC1.senderId === A.id);

  wsB.send({ type: 'SEND', conversationId: cid, clientMsgId: 'g2_' + suffix, contentType: 'TEXT', content: '群消息二号' });
  await wsB.waitFor((f) => f.type === 'ACK' && f.clientMsgId === 'g2_' + suffix);
  await wsA.waitFor((f) => f.type === 'PUSH' && f.content === '群消息二号');
  await wsC.waitFor((f) => f.type === 'PUSH' && f.content === '群消息二号');
  ok('群成员之间双向收发');

  console.log('== 未读与已读 ==');
  const convB2 = await api('GET', '/conversations', B.token);
  const groupConv2 = convB2.json.data.find((c) => String(c.conversationId) === String(cid));
  check('B 群未读数=1', Number(groupConv2?.unreadCount) === 1, String(groupConv2?.unreadCount));
  await api('POST', '/conversations/' + cid + '/read', B.token, { seq: 2 });
  const convB3 = await api('GET', '/conversations', B.token);
  const groupConv3 = convB3.json.data.find((c) => String(c.conversationId) === String(cid));
  check('B 已读后未读数=0', Number(groupConv3?.unreadCount) === 0, String(groupConv3?.unreadCount));

  console.log('== 加人与角色 ==');
  const wsD = await connect(D.token);
  const added = await api('POST', '/groups/' + groupId + '/members', A.token, { memberIds: [D.id] });
  check('添加成员成功', added.json?.code === 0, JSON.stringify(added.json?.message));
  const notifyD = await wsD.waitFor((f) => f.type === 'NOTIFY' && f.notifyType === 'GROUP_INVITE');
  check('D 收到实时群邀请', notifyD.content.includes('E2E 群聊'));
  const detailA = await api('GET', '/groups/' + groupId, A.token);
  check('群成员数量=4', Number(detailA.json.data.memberCount) === 4, String(detailA.json.data.memberCount));

  const promoted = await api('PATCH', '/groups/' + groupId + '/members/' + B.id + '/role', A.token, { role: 'ADMIN' });
  check('设置管理员成功', promoted.json?.code === 0, JSON.stringify(promoted.json?.message));
  const adminDetail = promoted.json.data.members.find((m) => String(m.userId) === String(B.id));
  check('B 角色=ADMIN', adminDetail?.role === 'ADMIN', adminDetail?.role);

  const noticeUpdate = await api('PATCH', '/groups/' + groupId, B.token, { notice: '新的群公告' });
  check('管理员可修改群公告', noticeUpdate.json?.data?.notice === '新的群公告', noticeUpdate.json?.data?.notice);
  const memberUpdate = await api('PATCH', '/groups/' + groupId, D.token, { notice: '越权公告' });
  check('普通成员修改公告被拒 403', memberUpdate.status === 403, String(memberUpdate.status));

  console.log('== 移除成员 ==');
  const kick = await api('DELETE', '/groups/' + groupId + '/members/' + C.id, A.token);
  check('移除成员成功', kick.status === 200, String(kick.status));
  const removedNotify = await wsC.waitFor((f) => f.type === 'NOTIFY' && f.notifyType === 'GROUP_REMOVED');
  check('C 收到被移出通知', removedNotify.content.includes('移出群聊'));
  const convC = await api('GET', '/conversations', C.token);
  const stillThere = convC.json.data.some((c) => String(c.conversationId) === String(cid));
  check('C 的会话列表不再包含该群', !stillThere);
  const historyC = await api('GET', '/conversations/' + cid + '/messages', C.token);
  check('C 无法拉取群消息 403', historyC.status === 403, String(historyC.status));

  const wsMsg = '踢人后的消息';
  wsA.send({ type: 'SEND', conversationId: cid, clientMsgId: 'g3_' + suffix, contentType: 'TEXT', content: wsMsg });
  await wsA.waitFor((f) => f.type === 'ACK' && f.clientMsgId === 'g3_' + suffix);
  await wsB.waitFor((f) => f.type === 'PUSH' && f.content === wsMsg);
  await wsD.waitFor((f) => f.type === 'PUSH' && f.content === wsMsg);
  await sleep(600);
  const cGotIt = wsC.frames.some((f) => f.type === 'PUSH' && f.content === wsMsg);
  check('被移除的 C 不再收到群消息', !cGotIt);

  const ownerLeave = await api('DELETE', '/groups/' + groupId + '/members/' + A.id, A.token);
  check('群主退群被拒 403', ownerLeave.status === 403, String(ownerLeave.status));

  console.log('== 通知中心 ==');
  const notificationsB = await api('GET', '/notifications', B.token);
  const typesB = new Set((notificationsB.json.data || []).map((n) => n.type));
  check('B 有好友申请/群邀请通知', typesB.has('FRIEND_REQUEST') && typesB.has('GROUP_INVITE'),
    JSON.stringify([...typesB]));
  const unreadB = await api('GET', '/notifications/unread-count', B.token);
  check('B 有未读通知', Number(unreadB.json.data.count) > 0, String(unreadB.json.data.count));
  await api('POST', '/notifications/read-all', B.token);
  const unreadB2 = await api('GET', '/notifications/unread-count', B.token);
  check('B 全部已读后未读数=0', Number(unreadB2.json.data.count) === 0, String(unreadB2.json.data.count));

  const notificationsD = await api('GET', '/notifications', D.token);
  check('D 收到群邀请通知', (notificationsD.json.data || []).some((n) => n.type === 'GROUP_INVITE'));

  wsA.close(); wsB.close(); wsC.close(); wsD.close();
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
