/**
 * AI 助手 E2E：
 * - 状态、知识库、对话、记忆、内容审核
 * - 模型不可用时允许降级响应；REQUIRE_MODEL=1 时要求真实模型成功
 */
const BASE = process.env.BASE || 'http://127.0.0.1:8080';
const REQUIRE_MODEL = process.env.REQUIRE_MODEL === '1';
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

const suffix = Date.now();
const registered = await api('POST', '/auth/register', null,
  { username: 'ai_e2e_' + suffix, password: 'aipass123', nickname: 'AIE2E' });
const token = registered.json.data.accessToken;

try {
  const status = await api('GET', '/ai/status', token);
  check('AI 状态可用', status.json?.data?.enabled === true, JSON.stringify(status.json?.data));
  check('RAG 已就绪', status.json?.data?.ragReady === true, JSON.stringify(status.json?.data));

  const knowledge = await api('POST', '/ai/knowledge', token, {
    title: '测试知识', content: 'HelloChat 红包使用 Redis Lua 原子领取，不会超发。'
  });
  check('知识库写入成功', knowledge.json?.code === 0, JSON.stringify(knowledge.json?.message));

  const search = await api('GET', '/ai/search?q=' + encodeURIComponent('红包会不会超发'), token);
  check('LangChain4j RAG 检索命中',
    (search.json?.data?.hits || []).some((hit) => hit.includes('Lua') || hit.includes('超发')),
    JSON.stringify(search.json?.data));

  const chat = await api('POST', '/ai/chat', token, {
    sessionId: 'e2e', message: '红包会不会超发？'
  });
  check('AI 对话返回非空', chat.json?.code === 0 && Boolean(chat.json?.data?.answer),
    JSON.stringify(chat.json?.data));
  if (REQUIRE_MODEL) {
    check('真实模型调用成功', chat.json?.data?.modelAvailable === true,
      JSON.stringify(chat.json?.data));
  } else if (chat.json?.data?.modelAvailable === false) {
    console.log('WARN  当前模型不可用，已返回降级提示');
  }

  const history = await api('GET', '/ai/history?sessionId=e2e', token);
  const roles = (history.json?.data?.turns || []).map((t) => t.role);
  check('对话记忆包含 user/assistant',
    roles.includes('user') && roles.includes('assistant'), JSON.stringify(roles));

  const blocked = await api('POST', '/ai/chat', token, {
    sessionId: 'e2e', message: '这是诈骗内容'
  });
  check('AI 输入敏感词被拒绝', blocked.status === 400, String(blocked.status));

  const anonymous = await api('POST', '/ai/chat', null, {
    sessionId: 'e2e', message: 'hi'
  });
  check('AI 接口需要登录', anonymous.status === 401, String(anonymous.status));
} catch (error) {
  bad('测试执行异常', error?.stack || String(error));
}
console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
