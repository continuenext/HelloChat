/**
 * 本轮社交补全 E2E：设备会话、好友备注/星标/标签、在线状态、会话删除、
 * 服务端消息删除、历史分页、消息收藏、群转让/上限/头像/解散、朋友圈部分可见/搜索/举报审核/图片审核。
 */
import { readFileSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:8081/ws';
let pass = 0;
let fail = 0;
const ok = (name) => { pass += 1; console.log('PASS  ' + name); };
const bad = (name, detail) => { fail += 1; console.log('FAIL  ' + name + (detail ? '  [' + detail + ']' : '')); };
const check = (name, cond, detail) => { if (cond) ok(name); else bad(name, detail); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + '/api/v1' + path, {
    method, headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function register(name) {
  const res = await api('POST', '/auth/register', null,
    { username: name, password: 'social123', nickname: name,
      deviceId: 'dev_' + name, deviceName: 'E2E Browser' });
  if (res.json?.code !== 0) throw new Error('register failed: ' + JSON.stringify(res.json));
  return {
    token: res.json.data.accessToken,
    refreshToken: res.json.data.refreshToken,
    name,
    id: null
  };
}

async function login(account, password, deviceId, deviceName) {
  const res = await api('POST', '/auth/login', null, {
    account, password, deviceId, deviceName
  });
  if (res.json?.code !== 0) throw new Error('login failed: ' + JSON.stringify(res.json));
  return res.json.data;
}

async function me(user) {
  const res = await api('GET', '/users/me', user.token);
  user.id = String(res.json.data.id);
  return user;
}

async function befriend(a, b) {
  await api('POST', '/friends/requests', a.token, { toUserId: b.id, message: 'social e2e' });
  const incoming = await api('GET', '/friends/requests', b.token);
  const request = (incoming.json?.data || [])
    .find((item) => String(item.fromUser.id) === String(a.id));
  await api('POST', '/friends/requests/' + request.id + '/accept', b.token);
}

async function send(token, conversationId, tag, content = '消息 ' + tag) {
  return api('POST', '/conversations/' + conversationId + '/messages', token, {
    clientMsgId: tag + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    contentType: 'TEXT',
    content
  });
}

async function uploadImage(token, path) {
  const form = new FormData();
  form.append('file', new Blob([readFileSync(path)], { type: 'image/png' }), path.split('/').pop());
  form.append('purpose', 'MOMENT_IMAGE');
  const res = await fetch(BASE + '/api/v1/files/upload', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

class WsClient {
  constructor(token) {
    this.frames = [];
    this.ws = new WebSocket(WS_URL + '?token=' + encodeURIComponent(token));
    this.waiters = [];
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
  waitFor(predicate, timeout = 8000) {
    const existing = this.frames.find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('ws timeout')), timeout);
      this.waiters.push({ predicate, resolve, timer });
    });
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const suffix = Date.now();
const A = await me(await register('social_a_' + suffix));
const B = await me(await register('social_b_' + suffix));
const C = await me(await register('social_c_' + suffix));
const D = await me(await register('social_d_' + suffix));
let wsB = null;

try {
  await befriend(A, B);
  await befriend(A, C);
  ok('测试好友关系建立');

  console.log('== 多设备会话 ==');
  const dLogin1 = await login(D.name, 'social123', 'device-d1', 'Device D1');
  const dLogin2 = await login(D.name, 'social123', 'device-d2', 'Device D2');
  const dSessions = await api('GET', '/auth/sessions', dLogin2.accessToken);
  check('同一账号存在两个设备会话',
    (dSessions.json?.data || []).filter((s) => ['device-d1', 'device-d2'].includes(s.deviceId)).length === 2,
    JSON.stringify(dSessions.json?.data));
  const dOldSession = (dSessions.json?.data || []).find((session) => session.deviceId === 'device-d1');
  const revoked = await api('DELETE', '/auth/sessions/' + dOldSession.sessionId, dLogin2.accessToken);
  check('指定设备下线成功', revoked.json?.code === 0, JSON.stringify(revoked.json));
  const oldAccess = await api('GET', '/users/me', dLogin1.accessToken);
  check('被下线设备的 access token 失效', oldAccess.status === 401, String(oldAccess.status));
  const oldRefresh = await api('POST', '/auth/refresh', null,
    { refreshToken: dLogin1.refreshToken });
  check('被下线设备的 refresh token 失效', oldRefresh.status === 401, String(oldRefresh.status));

  console.log('== 好友备注/星标/标签/在线状态 ==');
  const updatedFriend = await api('PATCH', '/friends/' + B.id, A.token,
    { remark: '老B', starred: true });
  check('好友备注和星标更新成功', updatedFriend.json?.code === 0,
    JSON.stringify(updatedFriend.json));
  const tag = await api('POST', '/friend-tags', A.token, { name: '同事' });
  check('创建好友标签成功', tag.json?.code === 0, JSON.stringify(tag.json));
  const tagId = tag.json.data.id;
  const tagged = await api('PUT', '/friends/' + B.id + '/tags', A.token,
    { tagIds: [tagId] });
  check('设置好友标签成功', tagged.json?.code === 0, JSON.stringify(tagged.json));
  const friendList = await api('GET', '/friends', A.token);
  const friendB = (friendList.json?.data || []).find((item) => String(item.userId) === String(B.id));
  check('好友列表返回备注/星标/标签/在线状态',
    friendB?.remark === '老B' && friendB?.starred === true &&
    (friendB?.tags || []).some((t) => t.name === '同事') &&
    ['ONLINE', 'BUSY', 'OFFLINE'].includes(friendB?.presence),
    JSON.stringify(friendB));

  wsB = new WsClient(B.token);
  await wsB.waitFor((frame) => frame.type === 'CONNECTED');
  await sleep(300);
  const onlineFriends = await api('GET', '/friends', A.token);
  const onlineB = (onlineFriends.json?.data || []).find((item) => String(item.userId) === String(B.id));
  check('WebSocket 连接后好友显示在线', onlineB?.presence === 'ONLINE',
    JSON.stringify(onlineB));

  console.log('== 会话与消息补全 ==');
  const conversation = await api('POST', '/conversations/single', A.token, { peerUserId: B.id });
  const conversationId = conversation.json.data.conversationId;

  for (let i = 0; i < 55; i += 1) {
    const sent = await send(A.token, conversationId, 'history_' + i);
    if (sent.json?.code !== 0) throw new Error('send history message failed: ' + JSON.stringify(sent.json));
    await sleep(60);
  }
  const convList = await api('GET', '/conversations', A.token);
  const convEntry = (convList.json?.data || [])
    .find((item) => String(item.conversationId) === String(conversationId));
  check('会话列表时间与最后消息时间一致',
    convEntry?.updatedAt === convEntry?.lastMessage?.createdAt,
    JSON.stringify({ updatedAt: convEntry?.updatedAt, last: convEntry?.lastMessage?.createdAt }));

  const history = await api('GET',
    '/conversations/' + conversationId + '/messages?limit=50', A.token);
  const nextBeforeSeq = history.json?.data?.nextBeforeSeq;
  check('历史消息返回 beforeSeq 游标', nextBeforeSeq != null,
    JSON.stringify(history.json?.data?.nextBeforeSeq));
  const older = await api('GET',
    '/conversations/' + conversationId + '/messages?beforeSeq=' + nextBeforeSeq + '&limit=20',
    A.token);
  check('可加载更早历史消息', (older.json?.data?.messages || []).length > 0,
    JSON.stringify((older.json?.data?.messages || []).length));

  const targetMessage = (history.json?.data?.messages || [])[0];
  const deleted = await api('POST', '/conversations/' + conversationId + '/messages/delete',
    A.token, { messageIds: [targetMessage.id] });
  check('服务端删除消息成功', deleted.json?.code === 0, JSON.stringify(deleted.json));
  const aHistoryAfter = await api('GET',
    '/conversations/' + conversationId + '/messages?limit=50', A.token);
  check('A 不再看到自己删除的消息',
    !(aHistoryAfter.json?.data?.messages || []).some((m) => String(m.id) === String(targetMessage.id)));
  const bHistoryAfter = await api('GET',
    '/conversations/' + conversationId + '/messages?limit=50', B.token);
  check('B 仍能看到该消息',
    (bHistoryAfter.json?.data?.messages || []).some((m) => String(m.id) === String(targetMessage.id)));

  const favoriteTarget = (aHistoryAfter.json?.data?.messages || [])
    .find((m) => m.type === 'TEXT' && !m.recalled);
  const favorite = await api('POST',
    '/conversations/' + conversationId + '/messages/' + favoriteTarget.id + '/favorite', A.token);
  check('收藏消息成功', favorite.json?.code === 0, JSON.stringify(favorite.json));
  const favorites = await api('GET', '/favorites', A.token);
  check('收藏列表包含消息', (favorites.json?.data || [])
    .some((item) => String(item.messageId) === String(favoriteTarget.id)),
    JSON.stringify(favorites.json?.data));
  await api('DELETE', '/favorites/' + favorite.json.data.id, A.token);

  const hidden = await api('DELETE', '/conversations/' + conversationId, A.token);
  check('删除会话成功', hidden.json?.code === 0, JSON.stringify(hidden.json));
  const aConvAfter = await api('GET', '/conversations', A.token);
  check('A 的会话列表不再包含已删除会话',
    !(aConvAfter.json?.data || []).some((c) => String(c.conversationId) === String(conversationId)));
  const bConvAfter = await api('GET', '/conversations', B.token);
  check('B 的会话列表不受影响',
    (bConvAfter.json?.data || []).some((c) => String(c.conversationId) === String(conversationId)));
  const revive = await send(B.token, conversationId, 'revive', '会话已恢复');
  const aConvRevived = await api('GET', '/conversations', A.token);
  const revivedEntry = (aConvRevived.json?.data || [])
    .find((c) => String(c.conversationId) === String(conversationId));
  check('新消息到达后会话重新出现', Boolean(revivedEntry));
  check('删除前会话预览包含新消息',
    String(revivedEntry?.lastMessage?.id) === String(revive.json?.data?.id),
    JSON.stringify(revivedEntry?.lastMessage));
  const unreadBeforeDelete = Number(revivedEntry?.unreadCount || 0);
  await api('POST', '/conversations/' + conversationId + '/messages/delete',
    A.token, { messageIds: [revive.json.data.id] });
  const aConvAfterUserDelete = await api('GET', '/conversations', A.token);
  const afterUserDelete = (aConvAfterUserDelete.json?.data || [])
    .find((c) => String(c.conversationId) === String(conversationId));
  check('删除最后一条消息后会话预览不再显示它',
    String(afterUserDelete?.lastMessage?.id) !== String(revive.json?.data?.id),
    JSON.stringify(afterUserDelete?.lastMessage));
  check('删除未读消息后未读数同步减少',
    Number(afterUserDelete?.unreadCount || 0) === Math.max(0, unreadBeforeDelete - 1),
    JSON.stringify({ before: unreadBeforeDelete, after: afterUserDelete?.unreadCount }));
  const bConvStillSees = await api('GET', '/conversations', B.token);
  const bEntry = (bConvStillSees.json?.data || [])
    .find((c) => String(c.conversationId) === String(conversationId));
  check('对方会话预览不受影响',
    String(bEntry?.lastMessage?.id) === String(revive.json?.data?.id),
    JSON.stringify(bEntry?.lastMessage));

  console.log('== 群聊补全 ==');
  const group = await api('POST', '/groups', A.token,
    { name: '社交补全群 ' + suffix, memberIds: [B.id], joinMode: 'FREE' });
  const groupId = group.json?.data?.id;
  check('创建群聊成功', group.json?.code === 0, JSON.stringify(group.json));
  const avatarFile = '/tmp/ocr-scan.png';
  const avatarForm = new FormData();
  avatarForm.append('file', new Blob([readFileSync(avatarFile)], { type: 'image/png' }), 'group.png');
  avatarForm.append('purpose', 'AVATAR');
  const avatarUpload = await fetch(BASE + '/api/v1/files/upload', {
    method: 'POST', headers: { Authorization: 'Bearer ' + A.token }, body: avatarForm
  }).then(async (res) => ({ status: res.status, json: await res.json().catch(() => null) }));
  const avatarSet = await api('PATCH', '/groups/' + groupId, A.token,
    { avatarUrl: avatarUpload.json?.data?.url });
  check('群头像更新成功', avatarSet.json?.code === 0 && Boolean(avatarSet.json?.data?.avatarUrl),
    JSON.stringify(avatarSet.json));
  const maxSet = await api('PATCH', '/groups/' + groupId, A.token, { maxMembers: 2 });
  check('群成员上限更新成功', maxSet.json?.data?.maxMembers === 2,
    JSON.stringify(maxSet.json?.data?.maxMembers));
  const addC = await api('POST', '/groups/' + groupId + '/members', A.token,
    { memberIds: [C.id] });
  check('达到群成员上限后不能加人', addC.status === 400, String(addC.status));
  const transfer = await api('PATCH', '/groups/' + groupId + '/owner', A.token,
    { userId: B.id });
  check('群主转让成功',
    String(transfer.json?.data?.ownerId) === String(B.id) && transfer.json?.data?.myRole === 'ADMIN',
    JSON.stringify(transfer.json?.data));
  const dissolved = await api('DELETE', '/groups/' + groupId, B.token);
  check('新群主解散群成功', dissolved.json?.code === 0, JSON.stringify(dissolved.json));
  const groupsAfter = await api('GET', '/groups', A.token);
  check('解散后群列表不再包含该群',
    !(groupsAfter.json?.data || []).some((g) => String(g.id) === String(groupId)));

  console.log('== 朋友圈补全 ==');
  const friendMoment = await api('POST', '/moments', A.token, {
    content: '好友可见 ' + suffix, visibility: 'FRIENDS', images: []
  });
  const partialMoment = await api('POST', '/moments', A.token, {
    content: '部分可见 ' + suffix, visibility: 'PARTIAL',
    images: [], visibleUserIds: [B.id]
  });
  check('发布部分好友可见动态成功', partialMoment.json?.code === 0,
    JSON.stringify(partialMoment.json));
  const bFeed = await api('GET', '/moments/feed?limit=50', B.token);
  const cFeed = await api('GET', '/moments/feed?limit=50', C.token);
  check('被选中的好友能看到部分可见动态',
    (bFeed.json?.data?.moments || []).some((m) => String(m.id) === String(partialMoment.json.data.id)));
  check('未被选中的好友看不到部分可见动态',
    !(cFeed.json?.data?.moments || []).some((m) => String(m.id) === String(partialMoment.json.data.id)));
  const bSearch = await api('GET', '/moments/search?q=' + encodeURIComponent('部分可见 ' + suffix), B.token);
  const cSearch = await api('GET', '/moments/search?q=' + encodeURIComponent('部分可见 ' + suffix), C.token);
  check('朋友圈搜索对可见好友生效',
    (bSearch.json?.data?.moments || []).length > 0);
  check('朋友圈搜索遵守部分可见权限',
    (cSearch.json?.data?.moments || []).length === 0);

  const safeUpload = await uploadImage(A.token, '/tmp/ocr-scan.png');
  check('安全图片通过内容审核', safeUpload.json?.code === 0,
    JSON.stringify(safeUpload.json));
  const unsafeUpload = await uploadImage(A.token, '/tmp/moderation-unsafe.png');
  check('违规图片被内容审核拒绝', unsafeUpload.status === 400,
    String(unsafeUpload.status) + ' ' + JSON.stringify(unsafeUpload.json));

  const reported = await api('POST', '/moments/' + friendMoment.json.data.id + '/report', C.token,
    { reason: '测试举报' });
  check('举报朋友圈成功', reported.json?.code === 0, JSON.stringify(reported.json));
  const admin = await login('demo001', 'demo123456', 'admin-device', 'Admin Browser');
  const reports = await api('GET', '/moments/reports?status=0&limit=100', admin.accessToken);
  const report = (reports.json?.data || []).find((item) =>
    String(item.momentId) === String(friendMoment.json.data.id));
  check('管理员能看到待处理举报', Boolean(report), JSON.stringify(reports.json?.data));
  if (report) {
    const handled = await api('POST', '/moments/reports/' + report.id + '/handle',
      admin.accessToken, { action: 'DELETE' });
    check('管理员删除被举报动态成功', handled.json?.code === 0, JSON.stringify(handled.json));
    const bFeedAfter = await api('GET', '/moments/feed?limit=50', B.token);
    check('被删除动态不再出现在好友 Feed',
      !(bFeedAfter.json?.data?.moments || []).some((m) =>
        String(m.id) === String(friendMoment.json.data.id)));
  }
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
} finally {
  if (wsB) wsB.close();
  if (B.id) {
    await sleep(300);
    const offline = await api('GET', '/friends', A.token);
    const finalB = (offline.json?.data || []).find((item) => String(item.userId) === String(B.id));
    if (finalB?.presence === 'OFFLINE') ok('WebSocket 断开后好友显示离线');
    else bad('WebSocket 断开后好友显示离线', JSON.stringify(finalB));
  }
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
