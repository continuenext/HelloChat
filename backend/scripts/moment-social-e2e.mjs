/**
 * 朋友圈增强 E2E：
 * - 发布/点赞/评论通知
 * - 举报与重复举报
 * - 敏感词审核
 * - Feed 缓存在好友发布后失效
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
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
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function register(name) {
  const res = await api('POST', '/auth/register', null,
    { username: name, password: 'socialpass123', nickname: name });
  const token = res.json.data.accessToken;
  const me = await api('GET', '/users/me', token);
  return { token, id: me.json.data.id, name };
}

async function befriend(a, b) {
  await api('POST', '/friends/requests', a.token, { toUserId: b.id, message: 'social' });
  const incoming = await api('GET', '/friends/requests', b.token);
  const req = incoming.json.data.find((r) => String(r.fromUser.id) === String(a.id));
  await api('POST', '/friends/requests/' + req.id + '/accept', b.token);
}

const suffix = Date.now();
const A = await register('social_a_' + suffix);
const B = await register('social_b_' + suffix);
await befriend(A, B);

try {
  const moment = await api('POST', '/moments', A.token, {
    content: '今天阳光很好', visibility: 'FRIENDS'
  });
  check('发布动态', moment.json?.code === 0, JSON.stringify(moment.json?.message));
  const mid = moment.json.data.id;

  const bNotices = await api('GET', '/notifications', B.token);
  check('好友收到新动态通知',
    (bNotices.json?.data || []).some((n) => n.type === 'MOMENT_PUBLISHED'));

  await api('POST', '/moments/' + mid + '/like', B.token);
  const likeNotices = await api('GET', '/notifications', A.token);
  check('作者收到点赞通知',
    (likeNotices.json?.data || []).some((n) => n.type === 'MOMENT_LIKE'));

  const comment = await api('POST', '/moments/' + mid + '/comments', B.token, { content: '确实不错' });
  check('雪花 ID 以字符串返回', typeof comment.json?.data?.id === 'string',
    typeof comment.json?.data?.id);
  const commentNotices = await api('GET', '/notifications', A.token);
  check('作者收到评论通知',
    (commentNotices.json?.data || []).some((n) => n.type === 'MOMENT_COMMENT'));

  const reply = await api('POST', '/moments/' + mid + '/comments', A.token, {
    content: '谢谢你的评论', parentId: comment.json.data.id, replyToUserId: B.id
  });
  check('回复评论成功', reply.json?.code === 0, JSON.stringify(reply.json?.message));
  check('回复挂到顶层评论线程',
    String(reply.json?.data?.parentId) === String(comment.json.data.id),
    JSON.stringify(reply.json?.data));
  check('回复返回被回复人',
    String(reply.json?.data?.replyToUserId) === String(B.id),
    JSON.stringify(reply.json?.data));
  const replyNotices = await api('GET', '/notifications', B.token);
  check('被回复人收到评论通知',
    (replyNotices.json?.data || []).some((n) => n.type === 'MOMENT_COMMENT'
      && n.content.includes('回复') && n.content.includes(B.name)));

  const spoof = await api('POST', '/moments/' + mid + '/comments', A.token, {
    content: '伪造回复对象', parentId: comment.json.data.id, replyToUserId: A.id
  });
  check('伪造被回复人被拒绝', spoof.status === 400, String(spoof.status));

  const replyToReply = await api('POST', '/moments/' + mid + '/comments', B.token, {
    content: '不客气', parentId: reply.json.data.id, replyToUserId: A.id
  });
  check('回复的回复仍挂到同一线程',
    String(replyToReply.json?.data?.parentId) === String(comment.json.data.id),
    JSON.stringify(replyToReply.json?.data));

  const forbiddenDelete = await api('DELETE',
    '/moments/' + mid + '/comments/' + reply.json.data.id, B.token);
  check('不能删除他人评论', forbiddenDelete.status === 403, String(forbiddenDelete.status));

  const ownComment = await api('POST', '/moments/' + mid + '/comments', B.token,
    { content: '待删除的评论' });
  const ownDelete = await api('DELETE',
    '/moments/' + mid + '/comments/' + ownComment.json.data.id, B.token);
  check('评论作者可删除自己的评论', ownDelete.json?.code === 0,
    JSON.stringify(ownDelete.json));

  const deleteThread = await api('DELETE',
    '/moments/' + mid + '/comments/' + comment.json.data.id, A.token);
  check('动态作者可删除评论线程', deleteThread.json?.code === 0,
    JSON.stringify(deleteThread.json));
  const afterDeleteFeed = await api('GET', '/moments/feed?limit=20', A.token);
  const afterDeleteMoment = (afterDeleteFeed.json?.data?.moments || [])
    .find((item) => String(item.id) === String(mid));
  check('删除顶层评论级联删除回复',
    (afterDeleteMoment?.comments || []).length === 0,
    JSON.stringify(afterDeleteMoment?.comments));

  const report = await api('POST', '/moments/' + mid + '/report', B.token, { reason: '测试举报' });
  check('举报成功', report.json?.code === 0, JSON.stringify(report.json?.message));
  const duplicate = await api('POST', '/moments/' + mid + '/report', B.token, { reason: '再次举报' });
  check('重复举报被拒绝', duplicate.status === 409, String(duplicate.status));
  const selfReport = await api('POST', '/moments/' + mid + '/report', A.token, { reason: '自己' });
  check('不能举报自己', selfReport.status === 400, String(selfReport.status));

  const badMoment = await api('POST', '/moments', A.token, {
    content: '这是赌博广告', visibility: 'FRIENDS'
  });
  check('朋友圈敏感词被拒绝', badMoment.status === 400, String(badMoment.status));

  const feed1 = await api('GET', '/moments/feed?limit=20', A.token);
  const before = (feed1.json?.data?.moments || []).length;
  const newMoment = await api('POST', '/moments', B.token, {
    content: 'B 的新动态', visibility: 'FRIENDS'
  });
  const feed2 = await api('GET', '/moments/feed?limit=20', A.token);
  check('好友发布后 Feed 缓存失效',
    (feed2.json?.data?.moments || []).some((m) => m.id === newMoment.json.data.id),
    'before=' + before);

  const other = await register('social_c_' + suffix);
  const privateMoment = await api('POST', '/moments', A.token, {
    content: '私密内容', visibility: 'PRIVATE'
  });
  const outsiderReport = await api('POST', '/moments/' + privateMoment.json.data.id + '/report',
    other.token, { reason: '看不到也要举报' });
  check('非好友不能举报私密动态', outsiderReport.status === 403, String(outsiderReport.status));
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}
console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
