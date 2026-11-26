/**
 * AI 每日 token 硬配额 E2E：
 * - 新用户返回默认额度
 * - 用量到上限后拒绝新请求（429）
 * - 额度恢复后对话正常并累计用量
 *
 * 需要本机可执行 docker exec 访问 hellochat-redis；可用 REDIS_CONTAINER 覆盖容器名。
 */
import {execFileSync} from 'node:child_process';

const BASE = (process.env.BASE || 'http://127.0.0.1:8080') + '/api/v1';
const CONTAINER = process.env.REDIS_CONTAINER || 'hellochat-redis';
let pass = 0;
let fail = 0;
const check = (name, ok, detail) => {
  if (ok) {
    pass++;
    console.log('PASS', name);
  } else {
    fail++;
    console.log('FAIL', name, detail || '');
  }
};

async function api(method, path, token, body) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(120_000)
  });
  return {status: response.status, json: await response.json().catch(() => null)};
}

function redis(...args) {
  return execFileSync('docker', ['exec', CONTAINER, 'redis-cli', ...args], {
    encoding: 'utf8',
    timeout: 10_000
  }).trim();
}

const suffix = Date.now().toString(36);
let token = null;
let conversationId = null;
let quotaKey = null;
try {
  const register = await api('POST', '/auth/register', null, {
    username: 'quota_' + suffix,
    password: 'quotapass123',
    nickname: 'Quota E2E'
  });
  token = register.json?.data?.accessToken;
  if (!token) throw new Error('注册失败: ' + JSON.stringify(register.json));

  const me = await api('GET', '/users/me', token);
  const userId = me.json?.data?.id;
  if (!userId) throw new Error('读取用户失败: ' + JSON.stringify(me.json));

  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
  quotaKey = `ai:quota:chat:${userId}:${date}`;

  const initial = await api('GET', '/ai/quota', token);
  check('额度接口可用', initial.json?.code === 0 && initial.json.data.limit > 0,
    JSON.stringify(initial.json));
  check('默认额度与配置一致', initial.json?.data?.limit === 200000,
    String(initial.json?.data?.limit));
  check('初始已用为 0', initial.json?.data?.used === 0, String(initial.json?.data?.used));

  const created = await api('POST', '/ai/conversations', token, {title: '配额测试'});
  conversationId = String(created.json?.data?.id);
  check('创建会话', Boolean(conversationId), JSON.stringify(created.json));

  redis('SET', quotaKey, String(initial.json.data.limit), 'EX', '3600');
  const rejected = await api('POST', '/ai/chat', token, {
    sessionId: conversationId,
    clientRequestId: 'quota_' + suffix + '_rejected',
    message: '你好'
  });
  check('额度用尽返回 429', rejected.status === 429, String(rejected.status));
  const messagesAfterReject = await api('GET', `/ai/conversations/${conversationId}/messages`, token);
  check('拒绝时不落库消息', (messagesAfterReject.json?.data || []).length === 0,
    JSON.stringify(messagesAfterReject.json?.data));

  redis('DEL', quotaKey);
  const accepted = await api('POST', '/ai/chat', token, {
    sessionId: conversationId,
    clientRequestId: 'quota_' + suffix + '_accepted',
    message: '用一句话说明什么是 HTTP。'
  });
  check('恢复额度后对话成功', accepted.json?.code === 0 && Boolean(accepted.json.data.answer),
    JSON.stringify(accepted.json));

  const after = await api('GET', '/ai/quota', token);
  check('对话后累计用量', after.json?.data?.used > 0, JSON.stringify(after.json?.data));
  check('剩余额度同步减少',
    after.json?.data?.remaining === after.json.data.limit - after.json.data.used,
    JSON.stringify(after.json?.data));

  const redisValue = Number(redis('GET', quotaKey));
  check('Redis 配额与接口一致', redisValue === after.json?.data?.used,
    `redis=${redisValue} api=${after.json?.data?.used}`);
} catch (error) {
  fail++;
  console.error('QUOTA E2E ERROR:', error?.stack || error);
} finally {
  if (quotaKey) {
    try {
      redis('DEL', quotaKey);
    } catch (error) {
      console.warn('清理配额 key 失败:', error.message);
    }
  }
  if (token && conversationId) {
    await api('DELETE', `/ai/conversations/${conversationId}`, token).catch(() => null);
  }
}

console.log('\n结果:', pass, '/', pass + fail);
process.exit(fail ? 1 : 0);
