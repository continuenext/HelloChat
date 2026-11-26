/**
 * “我的知识库”E2E：
 * - 首次进入自动创建个人知识库
 * - 重复获取不重复创建
 * - kb-tree 带 mine/ownerId
 * - 最多 3 级文件夹
 * - 清空 AI 历史
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
let pass = 0, fail = 0;
const check = (n, c, d) => { if (c) { pass++; console.log('PASS', n); } else { fail++; console.log('FAIL', n, d || ''); } };
async function api(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + '/api/v1' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const suffix = Date.now();
const reg = await api('POST', '/auth/register', null,
  { username: 'mykb_' + suffix, password: 'mykbpass123', nickname: 'MyKB' });
check('注册', reg.json?.code === 0, JSON.stringify(reg.json));
const token = reg.json.data.accessToken;
const conv = await api('POST', '/ai/conversations', token, { title: 'My Knowledge E2E' });
const conversationId = conv.json?.data?.id;
check('创建 AI 会话', Boolean(conversationId), JSON.stringify(conv.json));

const first = await api('GET', '/ai/my-knowledge', token);
check('自动创建我的知识库', first.json?.data?.length === 1
  && first.json.data[0].kbName === '我的知识库' && first.json.data[0].mine === true,
  JSON.stringify(first.json));
const kbId = first.json.data[0].kbId;
const second = await api('GET', '/ai/my-knowledge', token);
check('再次获取不重复创建', second.json?.data?.length === 1
  && second.json.data[0].kbId === kbId, JSON.stringify(second.json));

const tree = await api('GET', '/ai/kb-tree', token);
const mine = (tree.json?.data || []).find((kb) => String(kb.kbId) === String(kbId));
check('kb-tree 带 ownerId/mine', mine?.mine === true && String(mine.ownerId) === String(first.json.data[0].ownerId),
  JSON.stringify(mine));

let parentId = null;
for (let level = 1; level <= 3; level++) {
  const folder = await api('POST', '/ai/kbs/' + kbId + '/folders', token,
    { name: '第' + level + '级', parentId });
  check('创建第' + level + '级文件夹', folder.json?.code === 0, JSON.stringify(folder.json));
  parentId = folder.json?.data?.id;
}
const tooDeep = await api('POST', '/ai/kbs/' + kbId + '/folders', token,
  { name: '第4级', parentId });
check('第4级被拒绝', tooDeep.status === 400, String(tooDeep.status) + ' ' + JSON.stringify(tooDeep.json));

const clear = await api('DELETE', '/ai/history?sessionId=' + conversationId, token);
check('清空 AI 历史成功', clear.json?.code === 0, JSON.stringify(clear.json));
const history = await api('GET', '/ai/history?sessionId=' + conversationId, token);
check('清空后历史为空', (history.json?.data?.turns || []).length === 0, JSON.stringify(history.json));

console.log('\n结果: ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
