/**
 * 朋友圈端到端测试：
 * - 好友可见、非好友不可见、PRIVATE 仅自己
 * - 发布、点赞、评论、删除、分页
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
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function register(name) {
  const res = await api('POST', '/auth/register', null,
    { username: name, password: 'momentpass123', nickname: name });
  if (res.json?.code !== 0) throw new Error('register failed: ' + JSON.stringify(res.json));
  const token = res.json.data.accessToken;
  const me = await api('GET', '/users/me', token);
  return { token, id: me.json.data.id, name };
}

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=',
  'base64');

async function uploadMomentImage(token) {
  const form = new FormData();
  form.append('file', new Blob([TINY_PNG], { type: 'image/png' }), 'moment.png');
  form.append('purpose', 'MOMENT_IMAGE');
  const res = await fetch(BASE + '/api/v1/files/upload', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form
  });
  const json = await res.json().catch(() => null);
  if (json?.code !== 0) throw new Error('upload image failed: ' + JSON.stringify(json));
  return json.data.url;
}

async function befriend(a, b) {
  await api('POST', '/friends/requests', a.token, { toUserId: b.id, message: 'moment test' });
  const incoming = await api('GET', '/friends/requests', b.token);
  const request = incoming.json.data.find((r) => String(r.fromUser.id) === String(a.id));
  await api('POST', '/friends/requests/' + request.id + '/accept', b.token);
}

const suffix = Date.now();
const A = await register('mo_a_' + suffix);
const B = await register('mo_b_' + suffix);
const C = await register('mo_c_' + suffix);
await befriend(A, B);

try {
  const imageUrl = await uploadMomentImage(A.token);
  const created = await api('POST', '/moments', A.token, {
    content: 'A 的第一条动态',
    images: [imageUrl],
    visibility: 'FRIENDS'
  });
  check('发布动态成功', created.json?.code === 0, JSON.stringify(created.json?.message));
  const momentId = created.json.data.id;

  const feedB = await api('GET', '/moments/feed?limit=20', B.token);
  const momentForB = feedB.json.data.moments.find((m) => String(m.id) === String(momentId));
  check('好友能看到动态', Boolean(momentForB));
  check('图片数据返回', momentForB?.images?.length === 1, JSON.stringify(momentForB?.images));

  const feedC = await api('GET', '/moments/feed?limit=20', C.token);
  check('非好友看不到动态', !feedC.json.data.moments.some((m) => String(m.id) === String(momentId)));

  const liked = await api('POST', '/moments/' + momentId + '/like', B.token);
  check('点赞成功', liked.json?.data?.liked === true && Number(liked.json.data.likeCount) === 1,
    JSON.stringify(liked.json?.data));

  const feedB2 = await api('GET', '/moments/feed?limit=20', B.token);
  const likedMoment = feedB2.json.data.moments.find((m) => String(m.id) === String(momentId));
  check('点赞状态回显', likedMoment?.likedByMe === true);

  const feedA = await api('GET', '/moments/feed?limit=20', A.token);
  const aMoment = feedA.json.data.moments.find((m) => String(m.id) === String(momentId));
  check('作者看到点赞人昵称', (aMoment?.likeUserNames || []).includes(B.name),
    JSON.stringify(aMoment?.likeUserNames));

  const comment = await api('POST', '/moments/' + momentId + '/comments', B.token,
    { content: '不错不错' });
  check('评论成功', comment.json?.code === 0, JSON.stringify(comment.json?.message));
  const feedA2 = await api('GET', '/moments/feed?limit=20', A.token);
  const commented = feedA2.json.data.moments.find((m) => String(m.id) === String(momentId));
  check('评论出现在动态中', (commented?.comments || []).some((c) => c.content === '不错不错'));

  const privateMoment = await api('POST', '/moments', A.token, {
    content: 'A 的私密动态', visibility: 'PRIVATE'
  });
  const privateId = privateMoment.json.data.id;
  const privateFeedB = await api('GET', '/moments/feed?limit=50', B.token);
  check('好友看不到私密动态',
    !privateFeedB.json.data.moments.some((m) => String(m.id) === String(privateId)));
  const privateLike = await api('POST', '/moments/' + privateId + '/like', B.token);
  check('好友不能点赞私密动态 403', privateLike.status === 403, String(privateLike.status));

  const publicMoment = await api('POST', '/moments', B.token, {
    content: 'B 的公开动态', visibility: 'PUBLIC'
  });
  const publicId = publicMoment.json.data.id;
  const feedA3 = await api('GET', '/moments/feed?limit=50', A.token);
  check('好友能看到 PUBLIC 动态',
    feedA3.json.data.moments.some((m) => String(m.id) === String(publicId)));
  const publicLikeByC = await api('POST', '/moments/' + publicId + '/like', C.token);
  check('非好友可点赞 PUBLIC 动态', publicLikeByC.status === 200, String(publicLikeByC.status));

  const ids = [];
  for (let i = 1; i <= 25; i += 1) {
    const res = await api('POST', '/moments', A.token, { content: '分页动态 ' + i });
    if (res.json?.code !== 0) throw new Error('pagination create failed');
    ids.push(String(res.json.data.id));
  }
  const page1 = await api('GET', '/moments/feed?limit=10', A.token);
  check('分页第一页 10 条', page1.json.data.moments.length === 10,
    String(page1.json.data.moments.length));
  check('分页返回 nextBeforeId', page1.json.data.nextBeforeId != null);
  const page2 = await api('GET', '/moments/feed?limit=10&beforeId=' + page1.json.data.nextBeforeId, A.token);
  check('分页第二页 10 条', page2.json.data.moments.length === 10,
    String(page2.json.data.moments.length));
  const page1Ids = new Set(page1.json.data.moments.map((m) => String(m.id)));
  check('分页无重复', page2.json.data.moments.every((m) => !page1Ids.has(String(m.id))));

  const deleteByB = await api('DELETE', '/moments/' + momentId, B.token);
  check('删除他人动态被拒 403', deleteByB.status === 403, String(deleteByB.status));
  const deleteByA = await api('DELETE', '/moments/' + momentId, A.token);
  check('作者删除动态成功', deleteByA.status === 200, String(deleteByA.status));
  const feedAfterDelete = await api('GET', '/moments/feed?limit=50', A.token);
  check('删除后不再出现在 feed',
    !feedAfterDelete.json.data.moments.some((m) => String(m.id) === String(momentId)));
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
