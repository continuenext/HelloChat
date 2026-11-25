/* HelloChat API 客户端：令牌管理 + 自动刷新 + 统一错误处理 */
(() => {
  'use strict';

  const AUTH_KEY = 'hellochat_auth_v1';
  const BASE = '/api/v1';

  class AuthError extends Error {
    constructor(message = '登录已过期，请重新登录') {
      super(message);
      this.name = 'AuthError';
      this.status = 401;
    }
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(AUTH_KEY);
      if (!raw) return null;
      const session = JSON.parse(raw);
      if (!session || !session.accessToken || !session.refreshToken) return null;
      return session;
    } catch (e) {
      return null;
    }
  }

  let session = loadSession();

  function persist() {
    try {
      if (session) localStorage.setItem(AUTH_KEY, JSON.stringify(session));
      else localStorage.removeItem(AUTH_KEY);
    } catch (e) { /* ignore */ }
  }

  function setTokens(data) {
    session = {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      expiresAt: Date.now() + (Number(data.expiresIn) || 900) * 1000
    };
    persist();
  }

  function clear() {
    session = null;
    persist();
  }

  async function rawRequest(path, options) {
    const res = await fetch(BASE + path, options);
    let json = null;
    try { json = await res.json(); } catch (e) { /* empty body */ }
    return { res, json };
  }

  async function refresh() {
    if (!session || !session.refreshToken) throw new AuthError();
    let result;
    try {
      result = await rawRequest('/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: session.refreshToken })
      });
    } catch (e) {
      // 网络错误：交给调用方按离线处理
      throw e;
    }
    if (!result.res.ok || !result.json || result.json.code !== 0 || !result.json.data) {
      clear();
      throw new AuthError();
    }
    setTokens(result.json.data);
    return session;
  }

  async function ensureToken() {
    if (!session) throw new AuthError();
    if (!session.expiresAt || Date.now() > session.expiresAt - 60000) {
      await refresh();
    }
    return session.accessToken;
  }

  async function request(path, options = {}) {
    const method = options.method || 'GET';
    const auth = options.auth !== false;
    const retry = options.retry !== false;
    const headers = Object.assign({}, options.headers || {});
    if (auth) headers.Authorization = 'Bearer ' + await ensureToken();
    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
    if (options.body !== undefined && !isFormData) {
      headers['Content-Type'] = 'application/json';
    }

    let result;
    try {
      result = await rawRequest(path, {
        method,
        headers,
        body: options.body === undefined
          ? undefined
          : (isFormData ? options.body : JSON.stringify(options.body))
      });
    } catch (e) {
      const err = new Error('网络异常，请检查连接');
      err.cause = e;
      throw err;
    }

    if (result.res.status === 401 && auth && retry) {
      try {
        await refresh();
        return request(path, Object.assign({}, options, { retry: false }));
      } catch (e) {
        clear();
        if (e instanceof AuthError) throw e;
        throw e;
      }
    }

    if (!result.res.ok || (result.json && result.json.code !== 0)) {
      if (result.res.status === 401) clear();
      const err = new Error((result.json && result.json.message) || ('请求失败 HTTP ' + result.res.status));
      err.status = result.res.status;
      err.code = result.json ? result.json.code : undefined;
      throw err;
    }
    return result.json ? result.json.data : null;
  }

  async function streamRequest(path, body, onEvent, options = {}) {
    const auth = options.auth !== false;
    const retry = options.retry !== false;
    const headers = Object.assign({}, options.headers || {}, {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream'
    });
    if (auth) headers.Authorization = 'Bearer ' + await ensureToken();

    let res;
    try {
      res = await fetch(BASE + path, {
        method: options.method || 'POST',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: options.signal
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      const err = new Error('网络异常，请检查连接');
      err.cause = e;
      throw err;
    }

    if (res.status === 401 && auth && retry) {
      try {
        await refresh();
        return streamRequest(path, body, onEvent, Object.assign({}, options, { retry: false }));
      } catch (e) {
        clear();
        throw e instanceof AuthError ? e : new AuthError();
      }
    }

    if (!res.ok) {
      let payload = null;
      try { payload = await res.json(); } catch (e) { /* ignore */ }
      if (res.status === 401) clear();
      const err = new Error((payload && payload.message) || ('请求失败 HTTP ' + res.status));
      err.status = res.status;
      err.code = payload ? payload.code : undefined;
      throw err;
    }
    if (!res.body) {
      throw new Error('当前浏览器不支持流式响应');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const dispatch = (block) => {
      let event = 'message';
      const dataLines = [];
      block.split(/\r?\n/).forEach((line) => {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      });
      if (!dataLines.length) return;
      const raw = dataLines.join('\n');
      let payload = raw;
      try { payload = JSON.parse(raw); } catch (e) { /* plain text event */ }
      onEvent(event, payload);
    };

    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      buffer = buffer.replace(/\r\n/g, '\n');
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        if (block.trim()) dispatch(block);
        boundary = buffer.indexOf('\n\n');
      }
      if (done) break;
    }
    if (buffer.trim()) dispatch(buffer);
  }

  function deviceInfo() {
    let deviceId = '';
    try {
      deviceId = localStorage.getItem('hellochat_device_id') || '';
      if (!deviceId) {
        deviceId = (window.crypto && window.crypto.randomUUID)
          ? window.crypto.randomUUID().replace(/-/g, '')
          : 'dev_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
        localStorage.setItem('hellochat_device_id', deviceId);
      }
    } catch (e) {
      deviceId = 'dev_anonymous';
    }
    const ua = navigator.userAgent || '';
    const browser = /Edg\//.test(ua) ? 'Edge'
      : /Chrome\//.test(ua) ? 'Chrome'
      : /Firefox\//.test(ua) ? 'Firefox'
      : /Safari\//.test(ua) ? 'Safari' : '浏览器';
    const platform = /Android/.test(ua) ? 'Android'
      : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
      : /Windows/.test(ua) ? 'Windows'
      : /Mac OS/.test(ua) ? 'macOS'
      : /Linux/.test(ua) ? 'Linux' : 'Web';
    return { deviceId, deviceName: browser + ' · ' + platform };
  }

  async function login(account, password) {
    const device = deviceInfo();
    const data = await request('/auth/login', {
      method: 'POST', body: Object.assign({ account, password }, device), auth: false
    });
    setTokens(data);
    return data;
  }

  async function register(username, password, nickname) {
    const device = deviceInfo();
    const data = await request('/auth/register', {
      method: 'POST', body: Object.assign({ username, password, nickname }, device), auth: false
    });
    setTokens(data);
    return data;
  }

  async function logout() {
    try {
      if (session) {
        await request('/auth/logout', {
          method: 'POST',
          body: { refreshToken: session.refreshToken },
          retry: false
        });
      }
    } catch (e) { /* ignore */ }
    clear();
  }

  const isAuthError = (err) => Boolean(err && (err.name === 'AuthError' || err.status === 401));

  function syncFromStorage() {
    session = loadSession();
    return Boolean(session);
  }

  window.HCApi = {
    request,
    streamRequest,
    login,
    register,
    logout,
    hasSession: () => Boolean(session),
    getToken: () => (session ? session.accessToken : null),
    getExpiresAt: () => (session ? Number(session.expiresAt || 0) : 0),
    syncFromStorage,
    ensureToken,
    clear,
    isAuthError
  };
})();
