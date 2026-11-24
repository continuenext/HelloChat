/**
 * RAG 产品化 E2E：个人库、显式 ACL、文档版本/恢复、群知识库、用量统计、扫描件 OCR。
 * OCR_PDF 指向一个扫描版 PDF 时额外验证 OCR；未提供则跳过。
 */
import { existsSync, readFileSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const OCR_PDF = process.env.OCR_PDF || '';
const OCR_MARKER = process.env.OCR_MARKER || 'ZX-7788';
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
    { username: name, password: 'ragprod123', nickname: name });
  if (res.json?.code !== 0) throw new Error('register failed: ' + JSON.stringify(res.json));
  const token = res.json.data.accessToken;
  const me = await api('GET', '/users/me', token);
  return { token, id: String(me.json.data.id), name };
}

async function login(account, password) {
  const res = await api('POST', '/auth/login', null, { account, password });
  if (res.json?.code !== 0) throw new Error('login failed: ' + JSON.stringify(res.json));
  return res.json.data.accessToken;
}

async function befriend(a, b) {
  await api('POST', '/friends/requests', a.token, { toUserId: b.id, message: 'rag e2e' });
  const incoming = await api('GET', '/friends/requests', b.token);
  const request = (incoming.json?.data || [])
    .find((item) => String(item.fromUser.id) === String(a.id));
  await api('POST', '/friends/requests/' + request.id + '/accept', b.token);
}

async function upload(token, kbId, name, title, content, type = 'text/markdown') {
  const form = new FormData();
  form.append('file', new Blob([content], { type }), name);
  form.append('title', title);
  const res = await fetch(BASE + '/api/v1/ai/kbs/' + kbId + '/documents', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function uploadVersion(token, kbId, documentId, name, content) {
  const form = new FormData();
  form.append('file', new Blob([content], { type: 'text/markdown' }), name);
  const res = await fetch(BASE + '/api/v1/ai/kbs/' + kbId + '/documents/' +
    documentId + '/versions', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function uploadFile(token, kbId, path, title) {
  const form = new FormData();
  form.append('file', new Blob([readFileSync(path)], { type: 'application/pdf' }),
    path.split('/').pop());
  form.append('title', title);
  const res = await fetch(BASE + '/api/v1/ai/kbs/' + kbId + '/documents', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function waitReady(token, kbId, documentId, timeout = 180000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const res = await api('GET', '/ai/kbs/' + kbId + '/documents', token);
    const document = (res.json?.data || []).find((item) => String(item.id) === String(documentId));
    if (document?.status === 'READY') return document;
    if (document?.status === 'FAILED') throw new Error(document.errorMessage || 'ingestion failed');
    await sleep(1500);
  }
  throw new Error('document ingestion timeout');
}

async function search(token, kbId, query) {
  const res = await api('POST', '/ai/kbs/' + kbId + '/search-test', token, { query });
  return { status: res.status, hits: res.json?.data || [] };
}

const suffix = Date.now();
const owner = await register('rag_owner_' + suffix);
const reader = await register('rag_reader_' + suffix);
let personalKbId = null;
let groupKbId = null;
let groupId = null;
const markerA = 'RAG-PERSONAL-A-' + suffix;
const markerB = 'RAG-PERSONAL-B-' + suffix;
const markerGroup = 'RAG-GROUP-' + suffix;

try {
  console.log('== 个人知识库与 ACL ==');
  const created = await api('POST', '/ai/kbs', owner.token, {
    name: '个人库 ' + suffix, description: '个人 ACL 测试', scope: 'PERSONAL'
  });
  check('普通用户可创建个人知识库', created.json?.code === 0, JSON.stringify(created.json));
  personalKbId = created.json.data.id;
  check('个人库默认私有且可管理',
    created.json.data.scope === 'PERSONAL' &&
    created.json.data.visibility === 'PRIVATE' && created.json.data.canManage === true,
    JSON.stringify(created.json.data));

  const doc1 = await upload(owner.token, personalKbId, 'v1.md', '版本测试文档',
    '# 版本一\n\n第一条知识标记：' + markerA + '\n');
  check('上传 v1 成功', doc1.json?.code === 0, JSON.stringify(doc1.json));
  const documentId = doc1.json.data.id;
  await waitReady(owner.token, personalKbId, documentId);
  check('owner 可检索个人库',
    (await search(owner.token, personalKbId, markerA)).hits.some((hit) =>
      String(hit.snippet).includes(markerA)));

  const readerListBefore = await api('GET', '/ai/kbs', reader.token);
  check('未授权用户看不到个人库',
    !(readerListBefore.json?.data || []).some((kb) => String(kb.id) === String(personalKbId)));
  const deniedSearch = await search(reader.token, personalKbId, markerA);
  check('未授权检索返回 403', deniedSearch.status === 403, String(deniedSearch.status));

  const grantRead = await api('POST', '/ai/kbs/' + personalKbId + '/acl', owner.token, {
    username: reader.name, permission: 'READ'
  });
  check('授予 READ 成功', grantRead.json?.code === 0, JSON.stringify(grantRead.json));
  const readerListAfter = await api('GET', '/ai/kbs', reader.token);
  check('授权后列表可见个人库',
    (readerListAfter.json?.data || []).some((kb) =>
      String(kb.id) === String(personalKbId) && kb.canWrite === false && kb.canManage === false),
    JSON.stringify(readerListAfter.json?.data));
  const readerSearch = await search(reader.token, personalKbId, markerA);
  check('READ 用户可检索',
    readerSearch.hits.some((hit) => String(hit.snippet).includes(markerA)),
    JSON.stringify(readerSearch.hits));
  const readerUploadDenied = await upload(reader.token, personalKbId, 'denied.md', '拒绝',
    '不应写入');
  check('READ 用户不能上传文档', readerUploadDenied.status === 403,
    String(readerUploadDenied.status));

  await api('POST', '/ai/kbs/' + personalKbId + '/acl', owner.token, {
    username: reader.name, permission: 'WRITE'
  });
  const readerUpload = await upload(reader.token, personalKbId, 'reader.md', '协作文档',
    '# 协作\n\nWRITE 用户上传的内容 ' + suffix + '\n');
  check('WRITE 用户可上传文档', readerUpload.json?.code === 0,
    JSON.stringify(readerUpload.json));
  const readerDocId = readerUpload.json.data.id;
  await waitReady(owner.token, personalKbId, readerDocId);
  const readerReindex = await api('POST',
    '/ai/kbs/' + personalKbId + '/documents/' + readerDocId + '/reindex', reader.token);
  check('WRITE 用户可重建索引', readerReindex.json?.code === 0,
    JSON.stringify(readerReindex.json));
  await waitReady(owner.token, personalKbId, readerDocId);
  const readerAclView = await api('GET', '/ai/kbs/' + personalKbId + '/acl', reader.token);
  check('WRITE 用户不能管理 ACL', readerAclView.status === 403, String(readerAclView.status));

  console.log('== 文档版本与恢复 ==');
  const v2 = await uploadVersion(owner.token, personalKbId, documentId, 'v2.md',
    '# 版本二\n\n第二条知识标记：' + markerB + '\n');
  check('上传 v2 成功', v2.json?.code === 0, JSON.stringify(v2.json));
  await waitReady(owner.token, personalKbId, documentId);
  check('v2 检索命中新内容',
    (await search(owner.token, personalKbId, markerB)).hits.some((hit) =>
      String(hit.snippet).includes(markerB)));
  const versions = await api('GET',
    '/ai/kbs/' + personalKbId + '/documents/' + documentId + '/versions', owner.token);
  const versionList = versions.json?.data || [];
  check('版本历史包含 v1/v2 且 v2 为当前',
    versionList.some((item) => item.version === 1) &&
    versionList.some((item) => item.version === 2 && item.current === true),
    JSON.stringify(versionList));

  const restored = await api('POST', '/ai/kbs/' + personalKbId + '/documents/' +
    documentId + '/versions/1/restore', owner.token);
  check('恢复 v1 成功', restored.json?.code === 0, JSON.stringify(restored.json));
  await waitReady(owner.token, personalKbId, documentId);
  check('恢复后检索到 v1 内容',
    (await search(owner.token, personalKbId, markerA)).hits.some((hit) =>
      String(hit.snippet).includes(markerA)));
  const versionsAfter = await api('GET',
    '/ai/kbs/' + personalKbId + '/documents/' + documentId + '/versions', owner.token);
  check('恢复生成新版本 v3',
    (versionsAfter.json?.data || []).some((item) => item.version === 3 && item.current),
    JSON.stringify(versionsAfter.json?.data));

  console.log('== 群知识库 ==');
  await befriend(owner, reader);
  const groupCreated = await api('POST', '/groups', owner.token, {
    name: 'RAG 群 ' + suffix, memberIds: [reader.id], joinMode: 'FREE'
  });
  groupId = groupCreated.json?.data?.id;
  check('创建测试群成功', groupCreated.json?.code === 0, JSON.stringify(groupCreated.json));
  const groupKb = await api('POST', '/ai/kbs', owner.token, {
    name: '群库 ' + suffix, description: '群成员可检索', scope: 'GROUP',
    groupId: String(groupId)
  });
  check('群主可创建群知识库', groupKb.json?.code === 0, JSON.stringify(groupKb.json));
  groupKbId = groupKb.json.data.id;
  check('群库类型正确',
    groupKb.json.data.scope === 'GROUP' && String(groupKb.json.data.groupId) === String(groupId),
    JSON.stringify(groupKb.json.data));

  const groupDoc = await upload(owner.token, groupKbId, 'group.md', '群知识',
    '# 群知识\n\n群内共享标记：' + markerGroup + '\n');
  check('群库上传文档成功', groupDoc.json?.code === 0, JSON.stringify(groupDoc.json));
  await waitReady(owner.token, groupKbId, groupDoc.json.data.id);
  const memberSearch = await search(reader.token, groupKbId, markerGroup);
  check('普通群成员可检索群库',
    memberSearch.hits.some((hit) => String(hit.snippet).includes(markerGroup)),
    JSON.stringify(memberSearch.hits));
  const memberUpload = await upload(reader.token, groupKbId, 'member.md', '成员上传', '不应成功');
  check('普通群成员不能上传群库', memberUpload.status === 403, String(memberUpload.status));
  await api('PATCH', '/groups/' + groupId + '/members/' + reader.id + '/role', owner.token,
    { role: 'ADMIN' });
  const adminUpload = await upload(reader.token, groupKbId, 'admin.md', '管理员上传',
    '# 群管理员内容\n\n群管理员可上传 ' + suffix + '\n');
  check('群管理员可上传群库', adminUpload.json?.code === 0,
    JSON.stringify(adminUpload.json));
  await waitReady(owner.token, groupKbId, adminUpload.json.data.id);

  console.log('== 用量统计 ==');
  const usageDenied = await api('GET', '/ai/usage?days=1', reader.token);
  check('普通用户不能查看 AI 用量', usageDenied.status === 403, String(usageDenied.status));
  const adminToken = await login(process.env.ADMIN_ACCOUNT || 'demo001',
    process.env.ADMIN_PASSWORD || 'demo123456');
  const usage = await api('GET', '/ai/usage?days=1', adminToken);
  check('管理员可查看用量且记录了 Embedding token',
    usage.json?.code === 0 &&
    (usage.json?.data?.items || []).some((item) =>
      item.type === 'EMBEDDING' && Number(item.inputTokens) > 0),
    JSON.stringify(usage.json?.data));

  if (OCR_PDF && existsSync(OCR_PDF)) {
    console.log('== 扫描版 PDF OCR ==');
    const ocrKb = await api('POST', '/ai/kbs', owner.token, {
      name: 'OCR 测试 ' + suffix, scope: 'PERSONAL'
    });
    const ocrKbId = ocrKb.json.data.id;
    const ocrDoc = await uploadFile(owner.token, ocrKbId, OCR_PDF, '扫描件 OCR');
    check('扫描版 PDF 上传成功', ocrDoc.json?.code === 0, JSON.stringify(ocrDoc.json));
    const ready = await waitReady(owner.token, ocrKbId, ocrDoc.json.data.id);
    check('扫描版 PDF 完成 OCR 入库', ready.chunkCount > 0, JSON.stringify(ready));
    const ocrHits = await search(owner.token, ocrKbId, OCR_MARKER);
    check('OCR 文本可被检索',
      ocrHits.hits.some((hit) => String(hit.snippet).toUpperCase().includes(OCR_MARKER)),
      JSON.stringify(ocrHits.hits));
    await api('DELETE', '/ai/kbs/' + ocrKbId, owner.token);
  } else {
    console.log('SKIP  OCR：未提供 OCR_PDF');
  }
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
} finally {
  if (groupKbId != null) await api('DELETE', '/ai/kbs/' + groupKbId, owner.token).catch(() => null);
  if (personalKbId != null) await api('DELETE', '/ai/kbs/' + personalKbId, owner.token).catch(() => null);
  if (groupId != null) {
    await api('DELETE', '/groups/' + groupId, owner.token).catch(() => null);
  }
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
