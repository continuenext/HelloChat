/**
 * 聊天图片/文件消息 E2E：
 * - 上传 CHAT_IMAGE / CHAT_FILE
 * - 发送 IMAGE / FILE 消息并同步到历史
 * - 文件下载带原始文件名与 attachment
 * - 拒绝冒用他人文件、伪造 URL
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
    { username: name, password: 'chatfilepass123', nickname: name });
  const token = res.json.data.accessToken;
  const me = await api('GET', '/users/me', token);
  return { token, id: me.json.data.id };
}

async function befriend(a, b) {
  await api('POST', '/friends/requests', a.token, { toUserId: b.id, message: 'file' });
  const incoming = await api('GET', '/friends/requests', b.token);
  const req = incoming.json.data.find((r) => String(r.fromUser.id) === String(a.id));
  await api('POST', '/friends/requests/' + req.id + '/accept', b.token);
}

async function upload(token, bytes, type, name, purpose) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  form.append('purpose', purpose);
  const res = await fetch(BASE + '/api/v1/files/upload', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const suffix = Date.now();
const A = await register('chatfile_a_' + suffix);
const B = await register('chatfile_b_' + suffix);
const C = await register('chatfile_c_' + suffix);
await befriend(A, B);
const conversation = await api('POST', '/conversations/single', A.token, { peerUserId: B.id });
const cid = conversation.json.data.conversationId;

try {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z3ioAAAAASUVORK5CYII=',
    'base64');
  const image = await upload(A.token, png, 'image/png', 'pixel.png', 'CHAT_IMAGE');
  check('上传聊天图片', image.json?.code === 0, JSON.stringify(image.json?.message));
  const imageContent = JSON.stringify({
    url: image.json.data.url, objectKey: image.json.data.objectKey,
    fileName: 'pixel.png', sizeBytes: image.json.data.sizeBytes, contentType: 'image/png'
  });
  const imageMsg = await api('POST', '/conversations/' + cid + '/messages', A.token, {
    clientMsgId: 'img_' + suffix, contentType: 'IMAGE', content: imageContent
  });
  check('发送 IMAGE 消息', imageMsg.json?.data?.type === 'IMAGE');

  const fileText = Buffer.from('chat attachment content\n');
  const file = await upload(A.token, fileText, 'text/plain', '需求说明.txt', 'CHAT_FILE');
  check('上传聊天文件', file.json?.code === 0, JSON.stringify(file.json?.message));
  const fileContent = JSON.stringify({
    url: file.json.data.url, objectKey: file.json.data.objectKey,
    fileName: '需求说明.txt', sizeBytes: file.json.data.sizeBytes, contentType: 'text/plain'
  });
  const fileMsg = await api('POST', '/conversations/' + cid + '/messages', A.token, {
    clientMsgId: 'file_' + suffix, contentType: 'FILE', content: fileContent
  });
  check('发送 FILE 消息', fileMsg.json?.data?.type === 'FILE');

  const history = await api('GET', '/conversations/' + cid + '/messages?limit=10', B.token);
  const types = (history.json.data.messages || []).map((m) => m.type);
  check('接收方历史包含 IMAGE/FILE', types.includes('IMAGE') && types.includes('FILE'), JSON.stringify(types));

  const anonymousDownload = await fetch(BASE + file.json.data.url);
  check('未登录不能下载聊天文件', anonymousDownload.status === 401,
    String(anonymousDownload.status));

  const download = await fetch(BASE + file.json.data.url,
    { headers: { Authorization: 'Bearer ' + B.token } });
  const downloaded = Buffer.from(await download.arrayBuffer());
  check('会话成员可下载聊天文件', download.status === 200 && downloaded.equals(fileText),
    String(download.status));
  check('文件下载保留原始文件名',
    String(download.headers.get('content-disposition') || '').includes(encodeURIComponent('需求说明.txt')) ||
    String(download.headers.get('content-disposition') || '').includes('需求说明'),
    download.headers.get('content-disposition'));

  const uploaderDownload = await fetch(BASE + file.json.data.url,
    { headers: { Authorization: 'Bearer ' + A.token } });
  check('上传者可下载自己的聊天文件', uploaderDownload.status === 200,
    String(uploaderDownload.status));

  const outsiderDownload = await fetch(BASE + file.json.data.url,
    { headers: { Authorization: 'Bearer ' + C.token } });
  const outsiderBody = await outsiderDownload.text().catch(() => '');
  check('非会话成员不能下载聊天文件',
    outsiderDownload.status === 403 && outsiderBody.includes('无权访问'),
    'status=' + outsiderDownload.status + ', body=' + outsiderBody);

  const imageOutsider = await fetch(BASE + image.json.data.url,
    { headers: { Authorization: 'Bearer ' + C.token } });
  check('非会话成员不能查看聊天图片', imageOutsider.status === 403,
    String(imageOutsider.status));

  const spoof = await api('POST', '/conversations/' + cid + '/messages', B.token, {
    clientMsgId: 'spoof_' + suffix, contentType: 'IMAGE', content: imageContent
  });
  check('不能发送他人上传的文件', spoof.status === 403, String(spoof.status));

  const badUrl = await api('POST', '/conversations/' + cid + '/messages', A.token, {
    clientMsgId: 'bad_' + suffix, contentType: 'FILE',
    content: JSON.stringify({
      url: '/api/v1/files/other', objectKey: file.json.data.objectKey,
      fileName: 'x.txt', sizeBytes: 1, contentType: 'text/plain'
    })
  });
  check('伪造附件 URL 被拒绝', badUrl.status === 400, String(badUrl.status));
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}
console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
