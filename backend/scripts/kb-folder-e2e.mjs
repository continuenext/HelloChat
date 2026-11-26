/**
 * 知识库文件夹与对话检索范围 E2E：
 * - 多级文件夹、路径、上传归档
 * - 对话范围选择、目录隔离、范围外文档不参与检索
 * - 移动文档、非空目录保护、恢复默认、显式不使用知识库
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, d || ''); } };
async function api(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + '/api/v1' + path, { method, headers, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const suffix = Date.now();
const reg = await api('POST', '/auth/register', null, {
  username: 'kbfolder_' + suffix, password: 'kbfolder123', nickname: 'KBFolder'
});
check('注册用户', reg.json?.code === 0, JSON.stringify(reg.json));
const token = reg.json.data.accessToken;
const conv = await api('POST', '/ai/conversations', token, { title: 'KB Folder E2E' });
const sessionId = conv.json?.data?.id;
check('创建 AI 会话', Boolean(sessionId), JSON.stringify(conv.json));
const kb = await api('POST', '/ai/kbs', token, {
  name: '目录测试库 ' + suffix, description: 'folder e2e', scope: 'PERSONAL'
});
check('创建个人知识库', kb.json?.code === 0, JSON.stringify(kb.json));
const kbId = kb.json.data.id;
const folder = await api('POST', '/ai/kbs/' + kbId + '/folders', token, {
  name: '医学资料', parentId: null
});
check('创建一级文件夹', folder.json?.code === 0, JSON.stringify(folder.json));
const folderId = folder.json.data.id;
const child = await api('POST', '/ai/kbs/' + kbId + '/folders', token, {
  name: '考研408', parentId: folderId
});
check('创建二级文件夹', child.json?.code === 0, JSON.stringify(child.json));
const childId = child.json.data.id;
const tree = await api('GET', '/ai/kbs/' + kbId + '/folders', token);
check('文件夹树包含子目录', tree.json?.data?.[0]?.children?.[0]?.name === '考研408',
  JSON.stringify(tree.json));
check('文件夹树返回路径', tree.json?.data?.[0]?.children?.[0]?.path === '医学资料 / 考研408',
  JSON.stringify(tree.json?.data?.[0]?.children?.[0]));

const marker = 'HC_FOLDER_MARKER_' + suffix;
const text = new TextEncoder().encode(
  '# 目录测试\n\n' + marker + ' 是用于验证目录检索范围的专用标记。\n\n' +
  '如果用户选择的检索范围不包含本文件，则回答不应引用本段内容。\n');
const form = new FormData();
form.append('file', new Blob([text], { type: 'text/plain' }), 'folder-test-' + suffix + '.txt');
form.append('folderId', String(childId));
const upload = await api('POST', '/ai/kbs/' + kbId + '/documents', token, form);
check('上传到二级文件夹', upload.json?.code === 0, JSON.stringify(upload.json));
const docId = upload.json.data.id;
check('文档响应带目录', upload.json?.data?.folderId === childId,
  JSON.stringify(upload.json?.data));

let ready = null;
for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const docs = await api('GET', '/ai/kbs/' + kbId + '/documents', token);
  ready = (docs.json?.data || []).find((d) => String(d.id) === String(docId));
  if (ready?.status === 'READY') break;
  if (ready?.status === 'FAILED') break;
}
check('文档入库完成', ready?.status === 'READY', JSON.stringify(ready));

const defaultScope = await api('GET', '/ai/chat/scope?sessionId=' + sessionId, token);
check('默认范围包含个人库', (defaultScope.json?.data?.items || [])
  .some((item) => String(item.kbId) === String(kbId) && item.wholeKb === true),
  JSON.stringify(defaultScope.json));
check('默认范围标记 defaultScope', defaultScope.json?.data?.defaultScope === true);

const save = await api('PUT', '/ai/chat/scope', token, {
  sessionId,
  items: [{ kbId, folderIds: [childId] }]
});
check('保存文件夹范围', save.json?.data?.defaultScope === false &&
  save.json?.data?.items?.[0]?.folders?.[0]?.id === childId,
  JSON.stringify(save.json));

const chat = await api('POST', '/ai/chat', token, {
  sessionId,
  message: '请仅根据我选择的知识库回答：' + marker + ' 是做什么用的？'
});
check('范围内对话有回答', chat.json?.code === 0 && Boolean(chat.json?.data?.answer),
  JSON.stringify(chat.json));
const citations = chat.json?.data?.citations || [];
check('引用来自所选目录', citations.some((c) => c.folderPath === '医学资料 / 考研408'),
  JSON.stringify(citations));
check('引用包含目录文件', citations.some((c) => String(c.title || '').includes('folder-test-')),
  JSON.stringify(citations));

// 同库另一个目录：范围外文档不应被引用
const outsideFolder = await api('POST', '/ai/kbs/' + kbId + '/folders', token, {
  name: '其他资料', parentId: null
});
const outsideId = outsideFolder.json.data.id;
const outsideMarker = 'HC_OUTSIDE_MARKER_' + suffix;
const outsideText = new TextEncoder().encode(
  '# 其他资料\n\n' + outsideMarker + ' 是目录外标记，不应出现在受限检索里。\n');
const outsideForm = new FormData();
outsideForm.append('file', new Blob([outsideText], { type: 'text/plain' }),
  'outside-test-' + suffix + '.txt');
outsideForm.append('folderId', String(outsideId));
const outsideUpload = await api('POST', '/ai/kbs/' + kbId + '/documents', token, outsideForm);
const outsideDocId = outsideUpload.json.data.id;
for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const docs = await api('GET', '/ai/kbs/' + kbId + '/documents', token);
  const doc = (docs.json?.data || []).find((d) => String(d.id) === String(outsideDocId));
  if (doc?.status === 'READY' || doc?.status === 'FAILED') break;
}
const outsideChat = await api('POST', '/ai/chat', token, {
  sessionId,
  message: '请仅根据我选择的知识库回答：' + outsideMarker + ' 是什么？'
});
check('范围外文档不被引用', !(outsideChat.json?.data?.citations || [])
  .some((c) => String(c.title || '').includes('outside-test-')),
  JSON.stringify(outsideChat.json?.data?.citations));

const parentScope = await api('PUT', '/ai/chat/scope', token, {
  sessionId, items: [{ kbId, folderIds: [folderId] }]
});
check('选择父目录成功', parentScope.json?.data?.items?.[0]?.folders?.[0]?.id === folderId,
  JSON.stringify(parentScope.json));
const parentChat = await api('POST', '/ai/chat', token, {
  sessionId,
  message: '请仅根据我选择的知识库回答：' + marker + ' 是什么？'
});
check('父目录包含子目录文档', (parentChat.json?.data?.citations || [])
  .some((c) => String(c.title || '').includes('folder-test-')),
  JSON.stringify(parentChat.json?.data?.citations));

const moved = await api('PATCH', '/ai/kbs/' + kbId + '/documents/' + docId + '/folder', token,
  { folderId: folderId });
check('移动文档到父目录', moved.json?.data?.folderId === folderId, JSON.stringify(moved.json));
const deleteParent = await api('DELETE', '/ai/kbs/' + kbId + '/folders/' + folderId, token);
check('非空文件夹不能删除', deleteParent.status === 409, String(deleteParent.status));

const empty = await api('PUT', '/ai/chat/scope', token, {
  sessionId, items: []
});
check('可以显式选择不使用知识库', empty.json?.data?.defaultScope === false &&
  (empty.json?.data?.items || []).length === 0, JSON.stringify(empty.json));
const emptyChat = await api('POST', '/ai/chat', token, {
  sessionId,
  message: '请仅根据我选择的知识库回答：' + marker + ' 是什么？'
});
check('不使用知识库时没有引用', (emptyChat.json?.data?.citations || []).length === 0,
  JSON.stringify(emptyChat.json?.data?.citations));

// 群知识库必须显式选择，不能进入个人对话默认范围
async function registerUser(name) {
  const res = await api('POST', '/auth/register', null,
    { username: name, password: 'kbfolder123', nickname: name });
  const accessToken = res.json.data.accessToken;
  const profile = await api('GET', '/users/me', accessToken);
  return { token: accessToken, id: profile.json.data.id };
}
async function befriend(a, b) {
  await api('POST', '/friends/requests', a.token, { toUserId: b.id, message: 'kb folder' });
  const incoming = await api('GET', '/friends/requests', b.token);
  const request = (incoming.json?.data || [])
    .find((item) => String(item.fromUser.id) === String(a.id));
  await api('POST', '/friends/requests/' + request.id + '/accept', b.token);
}
const g1 = await registerUser('kbfolder_group_a_' + suffix);
const g2 = await registerUser('kbfolder_group_b_' + suffix);
await befriend(g1, g2);
const group = await api('POST', '/groups', g1.token, {
  name: '目录权限测试群 ' + suffix, memberIds: [g2.id], joinMode: 'FREE'
});
const groupId = group.json?.data?.id;
const groupKb = await api('POST', '/ai/kbs', g1.token, {
  name: '群目录测试库 ' + suffix, scope: 'GROUP', groupId
});
check('创建群知识库', groupKb.json?.code === 0, JSON.stringify(groupKb.json));
const groupKbId = groupKb.json?.data?.id;
const bTree = await api('GET', '/ai/kb-tree', g2.token);
check('群成员能在范围选择器看到群库', (bTree.json?.data || [])
  .some((kb) => String(kb.kbId) === String(groupKbId)), JSON.stringify(bTree.json));
const g2Conv = await api('POST', '/ai/conversations', g2.token, { title: 'Group Privacy E2E' });
const g2SessionId = g2Conv.json?.data?.id;
check('创建群隐私测试会话', Boolean(g2SessionId), JSON.stringify(g2Conv.json));
const bDefault = await api('GET', '/ai/chat/scope?sessionId=' + g2SessionId, g2.token);
check('群库不进入个人对话默认范围', !(bDefault.json?.data?.items || [])
  .some((item) => String(item.kbId) === String(groupKbId)),
  JSON.stringify(bDefault.json));
const bSelectGroup = await api('PUT', '/ai/chat/scope', g2.token, {
  sessionId: g2SessionId, items: [{ kbId: groupKbId, folderIds: [] }]
});
check('群库可以手动选择', bSelectGroup.json?.data?.items?.[0]?.kbId === groupKbId,
  JSON.stringify(bSelectGroup.json));
await api('DELETE', '/ai/chat/scope?sessionId=' + g2SessionId, g2.token);
await api('DELETE', '/ai/kbs/' + groupKbId, g1.token);

const reset = await api('DELETE', '/ai/chat/scope?sessionId=' + sessionId, token);
check('恢复默认范围', reset.json?.code === 0, JSON.stringify(reset.json));
const afterReset = await api('GET', '/ai/chat/scope?sessionId=' + sessionId, token);
check('恢复后 defaultScope=true', afterReset.json?.data?.defaultScope === true,
  JSON.stringify(afterReset.json));

console.log('\n结果: ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
