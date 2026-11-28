export function createSessionFeature(deps) {
  const { isLoggedIn, getWsClient, closeSession } = deps;
  const configuredIdleMs = Number(window.HC_SESSION_IDLE_MS);
  const SESSION_IDLE_MS = configuredIdleMs >= 1000 ? configuredIdleMs : 30 * 60 * 1000;
  const ACTIVITY_THROTTLE_MS = Math.min(5000, Math.max(100, Math.floor(SESSION_IDLE_MS / 4)));
  const SESSION_CHECK_INTERVAL_MS = Math.max(250, Math.min(30000, Math.floor(SESSION_IDLE_MS / 4)));

  let lastActivityAt = Date.now();
  let lastActivityWriteAt = 0;
  let idleTimer = null;
  let tokenRefreshTimer = null;
  let lastRevalidateAt = 0;
  let sessionClosing = false;

  function markActivity() {
    if (!isLoggedIn()) return;
    const now = Date.now();
    if (now - lastActivityWriteAt < ACTIVITY_THROTTLE_MS) return;
    lastActivityWriteAt = now;
    lastActivityAt = now;
  }

  function start() {
    stop();
    lastActivityAt = Date.now();
    lastActivityWriteAt = 0;
    lastRevalidateAt = 0;
    sessionClosing = false;
    idleTimer = setInterval(checkIdle, SESSION_CHECK_INTERVAL_MS);
    scheduleTokenRefresh();
  }

  function stop() {
    if (idleTimer) {
      clearInterval(idleTimer);
      idleTimer = null;
    }
    if (tokenRefreshTimer) {
      clearTimeout(tokenRefreshTimer);
      tokenRefreshTimer = null;
    }
  }

  function checkIdle() {
    if (!isLoggedIn()) return;
    if (Date.now() - lastActivityAt >= SESSION_IDLE_MS) {
      closeSession('长时间未操作，已自动退出', true);
    }
  }

  function scheduleTokenRefresh() {
    if (tokenRefreshTimer) {
      clearTimeout(tokenRefreshTimer);
      tokenRefreshTimer = null;
    }
    if (!isLoggedIn()) return;
    const expiresAt = window.HCApi.getExpiresAt();
    if (!expiresAt) return;
    const delay = Math.max(5000, expiresAt - Date.now() - 60000);
    tokenRefreshTimer = setTimeout(async () => {
      if (!isLoggedIn()) return;
      try {
        await window.HCApi.ensureToken();
        const ws = getWsClient();
        if (ws) ws.reconnect();
        scheduleTokenRefresh();
      } catch (e) {
        if (window.HCApi.isAuthError(e)) {
          closeSession('登录已过期，请重新登录', false);
        } else {
          tokenRefreshTimer = setTimeout(scheduleTokenRefresh, 30000);
        }
      }
    }, delay);
  }

  async function revalidateSession() {
    if (!isLoggedIn() || sessionClosing) return;
    const now = Date.now();
    if (now - lastRevalidateAt < 30000) return;
    lastRevalidateAt = now;
    try {
      await window.HCApi.request('/users/me');
    } catch (e) {
      if (window.HCApi.isAuthError(e)) {
        closeSession('登录已过期，请重新登录', false);
      }
    }
  }


  return {
    markActivity,
    start,
    stop,
    scheduleTokenRefresh,
    revalidateSession,
    isClosing: () => sessionClosing,
    beginClose: () => { sessionClosing = true; },
    endClose: () => { sessionClosing = false; }
  };
}
