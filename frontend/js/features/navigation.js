/**
 * 浏览器前进/后退与页面内返回的统一历史层。
 *
 * - 只在用户主动切换页面/会话时 pushState；
 * - 弹窗、图片预览、通话等浮层不单独占历史记录，返回时优先关闭；
 * - 根页面保留一条 guard，后退时提示是否退出；
 * - 恢复快照时不再 push，避免历史递归。
 */
export function createNavigationFeature(deps) {
  const {
    capture,
    restore,
    hasOverlay,
    closeOverlays,
    confirmExit,
    isTopLevelView
  } = deps;

  let active = false;
  let restoring = false;
  let allowExit = false;

  const snapshotKey = (snapshot) => {
    try {
      return JSON.stringify(snapshot);
    } catch (e) {
      return '';
    }
  };

  function start() {
    active = true;
    restoring = false;
    allowExit = false;
    const snapshot = capture();
    const key = snapshotKey(snapshot);
    window.history.replaceState({ hcNav: 'base' }, '', window.location.href);
    window.history.pushState(
      { hcNav: 'guard', snapshot, key },
      '',
      window.location.href
    );
  }

  function stop() {
    active = false;
    restoring = false;
    allowExit = false;
  }

  function push(options = {}) {
    if (!active || restoring) return false;
    const snapshot = capture();
    const key = snapshotKey(snapshot);
    const current = window.history.state || {};
    const replace = Boolean(options.replace) && current.hcNav === 'nav';

    if (!replace && current.key === key && current.hcNav === 'nav') {
      return false;
    }
    if (!replace && current.hcNav === 'guard' && current.key === key) {
      return false;
    }

    if (replace) {
      window.history.replaceState({ hcNav: 'nav', snapshot, key }, '', window.location.href);
    } else {
      window.history.pushState({ hcNav: 'nav', snapshot, key }, '', window.location.href);
    }
    return true;
  }

  function back() {
    if (!active) return false;
    window.history.back();
    return true;
  }

  async function handlePopState(event) {
    if (!active) return;
    if (allowExit) {
      // 已确认退出：继续后退，直到离开当前站点/应用
      window.history.back();
      return;
    }
    if (restoring) return;

    // 浮层优先关闭，不改变页面层级。
    if (hasOverlay()) {
      closeOverlays();
      const snapshot = capture();
      const key = snapshotKey(snapshot);
      window.history.pushState({ hcNav: 'nav', snapshot, key }, '', window.location.href);
      return;
    }

    // 消息 / 通讯录 / 朋友圈 / AI 的主界面是应用边界：
    // 在这些页面返回时提示退出，而不是回到上一个页面。
    if (isTopLevelView()) {
      if (!confirmExit()) {
        const snapshot = capture();
        const key = snapshotKey(snapshot);
        window.history.pushState({ hcNav: 'guard', snapshot, key }, '', window.location.href);
        return;
      }
      allowExit = true;
      window.history.back();
      return;
    }

    const state = event.state;
    if (!state || state.hcNav === 'base') {
      if (!confirmExit()) {
        const snapshot = capture();
        const key = snapshotKey(snapshot);
        window.history.pushState({ hcNav: 'guard', snapshot, key }, '', window.location.href);
        return;
      }
      allowExit = true;
      window.history.back();
      return;
    }

    if (state.hcNav === 'guard' || state.hcNav === 'nav') {
      restoring = true;
      try {
        await restore(state.snapshot);
      } finally {
        restoring = false;
      }
    }
  }

  window.addEventListener('popstate', handlePopState);

  return {
    start,
    stop,
    push,
    back,
    isActive: () => active,
    isRestoring: () => restoring
  };
}
