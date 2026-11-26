/**
 * AI 知识库产品化 E2E：管理员、上传、异步入库、检索、权限、删除、重建。
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const REQUIRE_MODEL = process.env.REQUIRE_MODEL === '1';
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

async function login(account, password) {
  const res = await api('POST', '/auth/login', null, { account, password });
  if (res.json?.code !== 0) throw new Error('login failed: ' + JSON.stringify(res.json));
  return res.json.data.accessToken;
}

async function register(name) {
  const res = await api('POST', '/auth/register', null,
    { username: name, password: 'kbpass123', nickname: name });
  if (res.json?.code !== 0) throw new Error('register failed: ' + JSON.stringify(res.json));
  return res.json.data.accessToken;
}

async function uploadMarkdown(token, kbId, name, title, content) {
  const form = new FormData();
  form.append('file', new Blob([content], { type: 'text/markdown' }), name);
  form.append('title', title);
  const res = await fetch(BASE + '/api/v1/ai/kbs/' + kbId + '/documents', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token },
    body: form
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function waitReady(token, kbId, docId, timeout = 60000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const res = await api('GET', '/ai/kbs/' + kbId + '/documents', token);
    const document = (res.json?.data || []).find((item) => String(item.id) === String(docId));
    if (document?.status === 'READY') return document;
    if (document?.status === 'FAILED') throw new Error(document.errorMessage || 'ingestion failed');
    await sleep(1000);
  }
  throw new Error('document ingestion timeout');
}

const adminToken = await login('demo001', 'demo123456');
const normalToken = await register('kb_user_' + Date.now());
const normalConv = await api('POST', '/ai/conversations', normalToken, { title: 'KB E2E' });
const conversationId = normalConv.json?.data?.id;
const suffix = Date.now();
const kbName = 'E2E 知识库 ' + suffix;
const marker = 'HC-RAINBOW-' + suffix;

try {
  const me = await api('GET', '/users/me', adminToken);
  check('管理员角色已生效', me.json?.data?.role === 'ADMIN', JSON.stringify(me.json?.data));

  const denied = await api('POST', '/ai/kbs', normalToken, {
    name: '普通用户不能创建全局库 ' + suffix, visibility: 'PUBLIC', scope: 'GLOBAL'
  });
  check('普通用户不能创建全局知识库', denied.status === 403, String(denied.status));

  const created = await api('POST', '/ai/kbs', adminToken, {
    name: kbName,
    description: 'E2E 产品化测试',
    visibility: 'PUBLIC'
  });
  check('创建知识库成功', created.json?.code === 0, JSON.stringify(created.json));
  const kbId = created.json.data.id;

  const markdown = '# 彩虹计划\n\n彩虹计划的内部代号是 ' + marker +
    '，负责人是小北。\n\n## 注意事项\n\n该计划只用于 HelloChat 知识库 E2E 测试。\n';
  const uploaded = await uploadMarkdown(adminToken, kbId, 'rainbow.md', '彩虹计划手册', markdown);
  check('上传 Markdown 文档成功', uploaded.json?.code === 0, JSON.stringify(uploaded.json));
  const docId = uploaded.json.data.id;
  const ready = await waitReady(adminToken, kbId, docId);
  check('异步入库完成', ready.status === 'READY' && ready.chunkCount > 0,
    JSON.stringify(ready));

  const search = await api('POST', '/ai/kbs/' + kbId + '/search-test', adminToken, {
    query: '彩虹计划的内部代号'
  });
  const hits = search.json?.data || [];
  check('知识库检索命中', hits.some((hit) => String(hit.snippet).includes(marker)),
    JSON.stringify(hits));

  const duplicate = await uploadMarkdown(adminToken, kbId, 'rainbow.md', '重复文档', markdown);
  check('重复内容被拒绝', duplicate.status === 409, String(duplicate.status));

  const normalList = await api('GET', '/ai/kbs', normalToken);
  check('普通用户能看到公开知识库',
    (normalList.json?.data || []).some((kb) => String(kb.id) === String(kbId)),
    JSON.stringify(normalList.json?.data));

  const normalSearch = await api('POST', '/ai/kbs/' + kbId + '/search-test', normalToken, {
    query: '彩虹计划的内部代号'
  });
  check('普通用户可检索公开知识库',
    (normalSearch.json?.data || []).some((hit) => String(hit.snippet).includes(marker)),
    JSON.stringify(normalSearch.json?.data));

  const chat = await api('POST', '/ai/chat', normalToken, {
    sessionId: conversationId, message: '彩虹计划的内部代号是什么？'
  });
  check('AI 回答带知识库引用',
    (chat.json?.data?.citations || []).some((citation) =>
      String(citation.title).includes('彩虹计划') || String(citation.documentId) === String(docId)),
    JSON.stringify(chat.json?.data?.citations));
  if (REQUIRE_MODEL) {
    check('真实模型使用知识库回答',
      String(chat.json?.data?.answer || '').includes(marker) ||
      String(chat.json?.data?.answer || '').includes('代号'),
      JSON.stringify(chat.json?.data?.answer));
  }

  await api('POST', '/ai/chat', normalToken, {
    sessionId: conversationId, message: '彩虹计划是什么？'
  });
  const followUp = await api('POST', '/ai/chat', normalToken, {
    sessionId: conversationId, message: '它呢？'
  });
  check('追问会结合上一轮问题做检索改写',
    (followUp.json?.data?.citations || []).some((citation) =>
      String(citation.title).includes('彩虹计划') || String(citation.documentId) === String(docId)),
    JSON.stringify(followUp.json?.data?.citations));

  const privateKb = await api('POST', '/ai/kbs', adminToken, {
    name: '私有知识库 ' + suffix, visibility: 'PRIVATE'
  });
  const privateId = privateKb.json.data.id;
  const privateDenied = await api('POST', '/ai/kbs/' + privateId + '/search-test', normalToken, {
    query: 'anything'
  });
  check('普通用户不能访问私有知识库', privateDenied.status === 403, String(privateDenied.status));
  const normalPrivateList = await api('GET', '/ai/kbs', normalToken);
  check('普通用户看不到私有知识库',
    !(normalPrivateList.json?.data || []).some((kb) => String(kb.id) === String(privateId)));

  const reindexed = await api('POST',
    '/ai/kbs/' + kbId + '/documents/' + docId + '/reindex', adminToken);
  check('提交重建索引成功', reindexed.json?.code === 0, JSON.stringify(reindexed.json));
  await waitReady(adminToken, kbId, docId);

  const removed = await api('DELETE',
    '/ai/kbs/' + kbId + '/documents/' + docId, adminToken);
  check('删除文档成功', removed.json?.code === 0, JSON.stringify(removed.json));
  const afterDelete = await api('POST', '/ai/kbs/' + kbId + '/search-test', adminToken, {
    query: '彩虹计划的内部代号'
  });
  check('删除后不再检索到文档',
    !(afterDelete.json?.data || []).some((hit) => String(hit.snippet).includes(marker)),
    JSON.stringify(afterDelete.json?.data));

  await api('DELETE', '/ai/kbs/' + kbId, adminToken);
  await api('DELETE', '/ai/kbs/' + privateId, adminToken);
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
