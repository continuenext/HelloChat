/**
 * 会话安全 E2E：
 * - refresh token 有效期 24 小时
 * - refresh 轮换后旧 refresh token 失效
 * - 登出清除绝对会话，refresh token 不能继续刷新
 * - 重新登录后可正常刷新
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

function jwtPayload(token) {
  const part = token.split('.')[1];
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

const suffix = Date.now();
const registered = await api('POST', '/auth/register', null, {
  username: 'auth_e2e_' + suffix, password: 'authpass123', nickname: 'AuthE2E'
});
check('注册成功', registered.json?.code === 0, JSON.stringify(registered.json?.message));
const first = registered.json.data;
const accessPayload = jwtPayload(first.accessToken);
const refreshPayload = jwtPayload(first.refreshToken);
check('access token 有效期 15 分钟', accessPayload.exp - accessPayload.iat === 900,
  String(accessPayload.exp - accessPayload.iat));
check('refresh token 有效期 24 小时', refreshPayload.exp - refreshPayload.iat === 86400,
  String(refreshPayload.exp - refreshPayload.iat));

const rotated = await api('POST', '/auth/refresh', null, { refreshToken: first.refreshToken });
check('refresh 轮换成功', rotated.json?.code === 0, JSON.stringify(rotated.json?.message));
const second = rotated.json.data;

const oldAgain = await api('POST', '/auth/refresh', null, { refreshToken: first.refreshToken });
check('旧 refresh token 轮换后失效', oldAgain.status === 401,
  'status=' + oldAgain.status + ', code=' + oldAgain.json?.code);

const logout = await api('POST', '/auth/logout', second.accessToken);
check('登出成功', logout.status === 200 && logout.json?.code === 0,
  JSON.stringify(logout.json?.message));

const afterLogout = await api('POST', '/auth/refresh', null, { refreshToken: second.refreshToken });
check('登出后 refresh token 不能再用', afterLogout.status === 401,
  'status=' + afterLogout.status + ', code=' + afterLogout.json?.code);

const loginAgain = await api('POST', '/auth/login', null, {
  account: 'auth_e2e_' + suffix, password: 'authpass123'
});
check('重新登录成功', loginAgain.json?.code === 0, JSON.stringify(loginAgain.json?.message));
const third = loginAgain.json.data;
const refreshAgain = await api('POST', '/auth/refresh', null, { refreshToken: third.refreshToken });
check('重新登录后可以刷新', refreshAgain.json?.code === 0, JSON.stringify(refreshAgain.json?.message));

console.log('\n========== 结果 ==========');
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
