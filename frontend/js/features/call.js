import { $, esc } from '../core/dom.js';
import { avatarHtml } from '../core/avatar.js';

export function createCallFeature() {
  let callTimer = null;
  let callTimeout = null;

  function clearTimers() {
    if (callTimer) { clearInterval(callTimer); callTimer = null; }
    if (callTimeout) { clearTimeout(callTimeout); callTimeout = null; }
  }

  function open(mode, target) {
    if (!target) return;
    const root = $('#callRoot');
    clearTimers();
    root.classList.remove('hidden');
    root.innerHTML =
      '<div class="call-card">' +
        '<div class="call-avatar">' + avatarHtml(target, 'lg') + '</div>' +
        '<div class="call-name">' + esc(target.name) + '</div>' +
        '<div class="call-status" id="callStatus">正在呼叫…</div>' +
        '<div class="call-badge">' + (mode === 'video' ? '视频通话' : '语音通话') + ' · 原型演示</div>' +
        '<div class="call-actions">' +
          '<button class="call-btn" title="静音">🔇</button>' +
          '<button class="call-btn hangup" data-action="hangup" title="挂断">📞</button>' +
          '<button class="call-btn" title="摄像头">🎥</button>' +
        '</div>' +
      '</div>';
    callTimeout = setTimeout(() => {
      let seconds = 0;
      const status = $('#callStatus');
      if (!status) return;
      status.textContent = '通话中 00:00';
      callTimer = setInterval(() => {
        seconds += 1;
        const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
        const ss = String(seconds % 60).padStart(2, '0');
        const element = $('#callStatus');
        if (element) element.textContent = '通话中 ' + mm + ':' + ss;
      }, 1000);
    }, 2200);
  }

  function close() {
    clearTimers();
    const root = $('#callRoot');
    if (!root) return;
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  function isOpen() {
    const root = $('#callRoot');
    return Boolean(root && !root.classList.contains('hidden'));
  }

  return { open, close, isOpen };
}
