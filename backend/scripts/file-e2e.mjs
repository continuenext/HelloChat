/**
 * 文件上传 E2E：
 * - 后端鉴权上传图片到本机 MinIO
 * - 图片通过后端只读接口访问，校验 Content-Type 与字节一致
 * - 拒绝非图片类型、路径穿越
 * - 朋友圈动态可以带图片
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

async function upload(token, bytes, type, name) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  form.append('purpose', 'MOMENT_IMAGE');
  const res = await fetch(BASE + '/api/v1/files/upload', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token },
    body: form
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

const suffix = Date.now();
const user = await api('POST', '/auth/register', null,
  { username: 'file_e2e_' + suffix, password: 'filepass123', nickname: 'FileE2E' });
check('注册用户', user.json?.code === 0, JSON.stringify(user.json?.message));
const token = user.json.data.accessToken;

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z3ioAAAAASUVORK5CYII=',
  'base64');

try {
  const uploaded = await upload(token, png, 'image/png', 'pixel.png');
  check('上传 PNG 成功', uploaded.json?.code === 0, JSON.stringify(uploaded.json?.message));
  const fileUrl = uploaded.json?.data?.url;
  check('返回对象 key', String(uploaded.json?.data?.objectKey || '').startsWith('moments/'));
  check('返回内容 URL', String(fileUrl || '').startsWith('/api/v1/files/content?key='));

  const anonymous = await fetch(BASE + fileUrl);
  check('未登录不能读取文件', anonymous.status === 401, String(anonymous.status));

  const content = await fetch(BASE + fileUrl,
    { headers: { Authorization: 'Bearer ' + token } });
  const returned = Buffer.from(await content.arrayBuffer());
  check('登录后可读取图片', content.status === 200, String(content.status));
  check('Content-Type 正确', content.headers.get('content-type') === 'image/png',
    content.headers.get('content-type'));
  check('图片字节一致', returned.equals(png));
  check('内容接口限制图片前缀',
    (await fetch(BASE + '/api/v1/files/content?key=' + encodeURIComponent('moments/../secret'),
      { headers: { Authorization: 'Bearer ' + token } })).status === 404);

  const meResponse = await fetch(BASE + '/api/v1/users/me',
    { headers: { Authorization: 'Bearer ' + token } });
  const setCookie = meResponse.headers.getSetCookie
    ? meResponse.headers.getSetCookie().join('; ')
    : String(meResponse.headers.get('set-cookie') || '');
  check('鉴权请求下发媒体 Cookie', /hc_media=/.test(setCookie), setCookie);
  check('媒体 Cookie 带 HttpOnly/SameSite/Path',
    /HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie)
      && /Path=\/api\/v1\/files\/content/.test(setCookie), setCookie);
  const cookiePair = setCookie.split(';')[0];
  const cookieContent = await fetch(BASE + fileUrl, { headers: { Cookie: cookiePair } });
  check('媒体 Cookie 可直接读取图片', cookieContent.status === 200,
    String(cookieContent.status));

  const html = await upload(token, Buffer.from('<script>alert(1)</script>'), 'text/html', 'x.html');
  check('拒绝非图片类型', html.status === 400 && String(html.json?.message || '').includes('图片'),
    'status=' + html.status + ', message=' + html.json?.message);

  const absoluteUrl = BASE + fileUrl;
  const moment = await api('POST', '/moments', token, {
    content: '带图片的动态', images: [absoluteUrl], visibility: 'FRIENDS'
  });
  check('发布带图片动态', moment.json?.code === 0, JSON.stringify(moment.json?.message));

  const feed = await api('GET', '/moments/feed?limit=10', token);
  const found = (feed.json?.data?.moments || []).find((m) =>
    (m.images || []).some((image) => image === absoluteUrl));
  check('Feed 返回图片地址', Boolean(found));
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
