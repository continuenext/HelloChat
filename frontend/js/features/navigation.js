/**
 * 浏览器前进/后退与页面内返回的统一历史层。
 *
 * - 只在用户主动切换页面/会话时 pushState；
 * - 普通弹窗、图片预览、通话等浮层不单独占历史记录，返回时优先关闭；
 * - 消息多选等可取消覆盖层占一条真实历史项，返回时自然回到内容页；
 * - 关闭浮层/取消退出时不在 popstate 里 pushState，避免破坏前进/后退栈；
 * - 主界面后退时确认退出登录；
 * - 恢复快照时不再 push，避免历史递归。
 */
export function createNavigationFeature(deps) {
  const {
    capture,
    restore,
    hasOverlay,
    closeOverlays,
    confirmExit,
    onExit,
    isReady,
    isTopLevelView,
    backFromContent
  } = deps;

  let active = false;
  let restoring = false;
  let allowExit = false;
  let currentIndex = -1;
  // 后退被浮层/退出确认消费时，等浏览器完成这次后退后再返回原来的历史位置，
  // 绝不在 popstate 里 pushState（部分浏览器会因此破坏前进/后退栈）。
  let pendingCancel = null;
  // 消息多选等可取消的覆盖层会占一条真实历史项：
  // 浏览器返回时天然退回到下面的内容页，不依赖 history.go()。
  let overlayHistory = null;
  // 退出登录后，移动端 WebView 可能不支持一次性回退到应用边界。
  // 此时用户按一次返回，就连续消费剩余的应用历史项，直到离开页面。
  let logoutEscape = false;
  let logoutUserBackSeen = false;
  let logoutEscapeTimer = null;

  function disarmLogoutEscape() {
    logoutEscape = false;
    logoutUserBackSeen = false;
    if (logoutEscapeTimer) {
      window.clearTimeout(logoutEscapeTimer);
      logoutEscapeTimer = null;
    }
  }

  function clearPendingCancel() {
    if (pendingCancel && pendingCancel.timer) {
      window.clearTimeout(pendingCancel.timer);
    }
    pendingCancel = null;
  }

  const snapshotKey = (snapshot) => {
    try {
      return JSON.stringify(snapshot);
    } catch (e) {
      return '';
    }
  };

  const navState = (snapshot, previous, kind = 'nav', index = 0) => ({
    hcNav: kind,
    snapshot,
    key: snapshotKey(snapshot),
    previous: previous || null,
    index
  });

  function start() {
    clearPendingCancel();
    disarmLogoutEscape();
    overlayHistory = null;
    // 刷新后会先安装历史边界，登录数据恢复完成时还会再调用一次 start。
    // 此时不能再替换/新增历史项，只刷新当前 guard 的快照。
    if (active) {
      const current = window.history.state || {};
      if (current.hcNav === 'guard') {
        window.history.replaceState(
          navState(capture(), null, 'guard', currentIndex),
          '',
          window.location.href
        );
      }
      return;
    }
    active = true;
    restoring = false;
    allowExit = false;
    const snapshot = capture();
    currentIndex = 0;
    window.history.replaceState({ hcNav: 'base', index: 0 }, '', window.location.href);
    // 主界面返回需要每次都提示退出。多留几条 guard，快速连续返回时
    // 也有应用历史项可以接住，不会直接退到浏览器之外。
    for (let i = 1; i <= 3; i += 1) {
      currentIndex = i;
      window.history.pushState(navState(snapshot, null, 'guard', i), '', window.location.href);
    }
  }

  function stop() {
    // 退出登录后把浏览器的历史位置退回应用边界，登录页再按一次返回就能离开，
    // 而不是在已经失效的应用历史项里反复空退。
    const unwind = active && currentIndex > 0 ? currentIndex : 0;
    active = false;
    restoring = false;
    allowExit = false;
    currentIndex = -1;
    clearPendingCancel();
    disarmLogoutEscape();
    overlayHistory = null;
    if (unwind) window.history.go(-unwind);
    logoutEscapeTimer = window.setTimeout(() => {
      logoutEscapeTimer = null;
      if (active) return;
      // 此时 stop() 里的回退已经结算。之后收到的 popstate 就是用户返回：
      // 连续消费 login 页下面残留的应用历史项，直到离开当前页面。
      logoutEscape = true;
      logoutUserBackSeen = false;
    }, 320);
  }

  function push(options = {}) {
    if (!active || restoring) return false;
    const snapshot = capture();
    const key = snapshotKey(snapshot);
    const current = window.history.state || {};
    const overlayEntry = Boolean(overlayHistory
      && current.index === overlayHistory.index && current.hcOverlay);
    const replace = (Boolean(options.replace) && current.hcNav === 'nav') || overlayEntry;

    if (!replace && current.key === key && current.hcNav === 'nav') {
      return false;
    }
    if (!replace && current.hcNav === 'guard' && current.key === key) {
      return false;
    }

    const previous = replace
      ? (current.previous || null)
      : (current.snapshot || null);
    clearPendingCancel();
    if (overlayEntry || overlayHistory) overlayHistory = null;
    if (replace) {
      window.history.replaceState(navState(snapshot, previous, 'nav', currentIndex), '', window.location.href);
    } else {
      currentIndex += 1;
      window.history.pushState(navState(snapshot, previous, 'nav', currentIndex), '', window.location.href);
    }
    return true;
  }

  function replaceCurrent() {
    if (!active || restoring) return false;
    clearPendingCancel();
    overlayHistory = null;
    const snapshot = capture();
    const current = window.history.state || {};
    if (current.hcNav === 'nav') {
      window.history.replaceState(
        navState(snapshot, current.previous || null, 'nav', currentIndex),
        '',
        window.location.href
      );
    } else if (current.hcNav === 'guard') {
      // 保留应用边界，在它上面放一个显式的页面状态。
      currentIndex += 1;
      window.history.pushState(navState(snapshot, current.snapshot || null, 'nav', currentIndex), '', window.location.href);
    } else {
      currentIndex += 1;
      window.history.pushState(navState(snapshot, null, 'nav', currentIndex), '', window.location.href);
    }
    return true;
  }

  /** 打开一个可取消的覆盖层，并占一条真实历史项。 */
  function pushOverlay(kind = 'overlay') {
    if (!active || restoring || overlayHistory) return false;
    const snapshot = capture();
    const current = window.history.state || {};
    currentIndex += 1;
    window.history.pushState(
      Object.assign(
        navState(snapshot, current.snapshot || null, 'nav', currentIndex),
        { hcOverlay: kind }
      ),
      '',
      window.location.href
    );
    overlayHistory = { kind, index: currentIndex };
    return true;
  }

  /** 主动关闭覆盖层时，同步消费它占用的历史项。 */
  function dismissOverlay() {
    if (!active || !overlayHistory) return false;
    const current = window.history.state || {};
    if (current.index !== overlayHistory.index || !current.hcOverlay) {
      overlayHistory = null;
      return false;
    }
    window.history.back();
    return true;
  }

  /** 页面内容被外部逻辑改写、不能再后退时，至少去掉当前历史项上的覆盖层标记。 */
  function discardOverlay() {
    if (!overlayHistory) return false;
    const index = overlayHistory.index;
    overlayHistory = null;
    const current = window.history.state || {};
    if (!active || current.index !== index || !current.hcOverlay) return false;
    window.history.replaceState(
      navState(capture(), current.previous || null, 'nav', index),
      '',
      window.location.href
    );
    return true;
  }

  function previousSnapshot() {
    const state = window.history.state;
    return state && state.previous ? state.previous : null;
  }

  function refreshGuard() {
    if (!active) return false;
    const current = window.history.state || {};
    if (current.hcNav !== 'guard') return false;
    window.history.replaceState(
      navState(capture(), null, 'guard', currentIndex),
      '',
      window.location.href
    );
    return true;
  }

  function back() {
    if (!active) return false;
    window.history.back();
    return true;
  }

  function exitApp() {
    if (typeof onExit === 'function') {
      onExit();
      return;
    }
    allowExit = true;
    window.history.back();
  }

  /**
   * 某些移动端 WebView 会忽略 popstate 里的 history.go()。
   * 如果前进没有发生，就把当前落点改写成页面现有状态；
   * 落点已经在 base 时再补一条 guard，保证下一次返回仍能被应用接住。
   */
  function holdCancelledBack(cancel) {
    const current = window.history.state || {};
    const index = Number.isInteger(current.index)
      ? current.index
      : Math.max(0, currentIndex);
    const kind = current.hcNav === 'guard' ? 'guard' : 'nav';
    const previous = current.previous || current.snapshot || null;
    window.history.replaceState(
      navState(cancel.snapshot, previous, kind, index),
      '',
      window.location.href
    );
    currentIndex = index;
    if (index <= 0) {
      currentIndex = 1;
      window.history.pushState(
        navState(cancel.snapshot, null, 'guard', currentIndex),
        '',
        window.location.href
      );
    }
  }

  /**
   * 后退已经被浮层/退出确认消费，需要留在当前页面：
   * 把浏览器的位置退回刚才的内容历史项，而不是在 popstate 里 pushState。
   * pushState 会截断前进栈并让部分浏览器的下一次后退跳过条目，甚至离开页面。
   */
  function cancelBack(previousIndex, targetIndex, snapshot) {
    let delta = 1;
    if (Number.isInteger(previousIndex) && Number.isInteger(targetIndex)
        && previousIndex > targetIndex && targetIndex >= 0) {
      delta = previousIndex - targetIndex;
    }
    const destinationIndex = targetIndex >= 0
      ? targetIndex + delta
      : (previousIndex >= 0 ? previousIndex : -1);
    const cancel = {
      index: destinationIndex,
      key: snapshotKey(snapshot),
      snapshot
    };
    pendingCancel = cancel;
    window.history.go(delta);
    cancel.timer = window.setTimeout(() => {
      if (pendingCancel !== cancel || !active) return;
      pendingCancel = null;
      holdCancelledBack(cancel);
    }, 200);
  }

  async function handlePopState(event) {
    if (!active) return;
    if (allowExit) {
      allowExit = false;
      window.history.back();
      return;
    }
    if (restoring) return;

    const state = event.state;
    const nextIndex = state && Number.isInteger(state.index) ? state.index : -1;
    const previousIndex = currentIndex;
    const direction = nextIndex >= 0 && nextIndex > currentIndex ? 'forward' : 'back';

    // 上一次后退是在关闭浮层/取消退出，现在正回到原来的内容历史项。
    // 页面内容已经在当时处理过，这里不再 restore，避免整页重渲染。
    if (pendingCancel) {
      const cancel = pendingCancel;
      const returned = direction === 'forward'
        && (cancel.index < 0 || nextIndex < 0 || nextIndex === cancel.index);
      if (returned) {
        clearPendingCancel();
        if (nextIndex >= 0) currentIndex = nextIndex;
        const snapshot = capture();
        const landed = state || {};
        const kind = landed.hcNav === 'guard' ? 'guard' : 'nav';
        const previous = landed.previous || landed.snapshot || null;
        const index = nextIndex >= 0
          ? nextIndex
          : (cancel.index >= 0 ? cancel.index : Math.max(0, currentIndex));
        if (!state || state.key !== snapshotKey(snapshot)) {
          window.history.replaceState(
            navState(snapshot, previous, kind, index),
            '',
            window.location.href
          );
        }
        return;
      }
      clearPendingCancel();
    }

    // 前进离开多选所在的历史项时，覆盖层由快照恢复逻辑关闭，标记随之失效。
    if (direction === 'forward') overlayHistory = null;

    // 覆盖层历史项被返回时，直接回到下面的内容页。
    if (direction === 'back' && overlayHistory
        && (nextIndex < 0 || nextIndex < overlayHistory.index)) {
      overlayHistory = null;
      if (nextIndex >= 0) currentIndex = nextIndex;
      closeOverlays();
      const snapshot = capture();
      // 单步后退的目标仍是当前内容：只关闭覆盖层，不重新渲染列表，保持滚动位置。
      if (!state || state.key === snapshotKey(snapshot)) return;
    }

    if (nextIndex >= 0) currentIndex = nextIndex;

    // 浮层优先关闭，不改变页面层级。只在后退时消费一次返回。
    if (direction === 'back' && hasOverlay()) {
      closeOverlays();
      cancelBack(previousIndex, nextIndex, capture());
      return;
    }

    if (direction === 'back' && typeof backFromContent === 'function'
        && backFromContent(state && state.snapshot ? state.snapshot : null)) {
      cancelBack(previousIndex, nextIndex, capture());
      return;
    }

    // 消息 / 通讯录 / 朋友圈 / AI 的主界面是应用边界：
    // 只在后退时提示退出登录；前进恢复页面。
    if (direction === 'back' && isTopLevelView()) {
      if (typeof isReady === 'function' && !isReady()) {
        // 刷新后会话仍在恢复：先不退出，等登录状态确定。
        cancelBack(previousIndex, nextIndex, capture());
        return;
      }
      if (!confirmExit()) {
        cancelBack(previousIndex, nextIndex, capture());
        return;
      }
      exitApp();
      return;
    }

    if (!state || state.hcNav === 'base') {
      if (direction === 'back') {
        // 历史栈异常时，如果当前实际在聊天/详情里，先退回上一级，不直接退出。
        if (typeof backFromContent === 'function' && backFromContent()) {
          cancelBack(previousIndex, nextIndex, capture());
          return;
        }
        if (typeof isReady === 'function' && !isReady()) {
          cancelBack(previousIndex, nextIndex, capture());
          return;
        }
        if (!confirmExit()) {
          cancelBack(previousIndex, nextIndex, capture());
          return;
        }
        exitApp();
      }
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

  // 已退出登录：一次返回就连续走完残留的应用历史项，最终离开页面。
  window.addEventListener('popstate', (event) => {
    if (active || !logoutEscape) return;
    const state = event.state || {};
    if (!state.hcNav || state.hcNav === 'base') {
      if (logoutUserBackSeen) {
        logoutEscape = false;
        window.history.back();
      } else {
        logoutEscape = false;
      }
      return;
    }
    logoutUserBackSeen = true;
    window.history.back();
  });

  return {
    start,
    stop,
    push,
    back,
    replaceCurrent,
    pushOverlay,
    dismissOverlay,
    discardOverlay,
    previousSnapshot,
    refreshGuard,
    isActive: () => active,
    isRestoring: () => restoring
  };
}
