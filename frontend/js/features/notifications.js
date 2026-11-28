import { esc } from '../core/dom.js';
import { formatListTime } from '../core/format.js';
import { showModal, showToast } from '../core/ui.js';

export function createNotificationFeature(deps) {
  const {
    updateBadges, refreshContacts, refreshConversations, softRender,
    activeChat, loadGroupDetail, render, renderListContent, isContactsView,
    handleLoadError
  } = deps;
  let notifyUnread = 0;
  let notifications = [];

  async function refreshCount() {
    try {
      const data = await window.HCApi.request('/notifications/unread-count');
      notifyUnread = Number((data && data.count) || 0);
      updateBadges();
    } catch (e) { /* ignore */ }
  }

  async function open() {
    try {
      const list = await window.HCApi.request('/notifications?limit=50');
      notifications = list || [];
      const rows = notifications.length
        ? notifications.map((notification) => {
            const icon = notification.type === 'FRIEND_REQUEST' ? '👋'
              : notification.type === 'FRIEND_ACCEPTED' ? '✅'
              : notification.type === 'GROUP_INVITE' ? '👥'
              : notification.type === 'GROUP_REMOVED' ? '🚪'
              : notification.type === 'GROUP_MENTION' ? '@' : '🔔';
            return '<div class="request-row">' +
              '<div class="avatar sm" style="background:var(--panel-3);color:var(--text)">' + icon + '</div>' +
              '<div class="request-info"><div class="request-name">' + esc(notification.title) + '</div>' +
              '<div class="request-msg">' + esc(notification.content || '') + ' · ' +
              esc(formatListTime(notification.createdAt)) + '</div></div>' +
              (notification.read ? '' : '<span class="tag">未读</span>') +
            '</div>';
          }).join('')
        : '<div class="empty"><div class="empty-icon">🔔</div>暂无通知</div>';
      showModal('<h3>通知</h3>' + rows +
        '<div class="modal-actions"><button class="btn-primary" data-action="modal-close">知道了</button></div>');
      await window.HCApi.request('/notifications/read-all', { method: 'POST' });
      notifyUnread = 0;
      updateBadges();
    } catch (e) {
      handleLoadError(e);
    }
  }

  function handleNotify(frame) {
    const message = frame.content
      ? frame.title + '：' + frame.content
      : frame.title || '收到一条通知';
    showToast(message);
    notifyUnread += 1;
    updateBadges();
    if (frame.notifyType === 'FRIEND_REQUEST' || frame.notifyType === 'FRIEND_ACCEPTED') {
      refreshContacts()
        .then(() => { if (isContactsView()) render(); else renderListContent(); })
        .catch(() => {});
    }
    if (frame.notifyType === 'GROUP_INVITE' || frame.notifyType === 'GROUP_REMOVED'
        || frame.notifyType === 'GROUP_DISSOLVED'
        || frame.notifyType === 'GROUP_JOIN_APPROVED' || frame.notifyType === 'GROUP_JOINED') {
      Promise.all([refreshContacts(), refreshConversations()])
        .then(() => softRender())
        .catch(() => {});
    }
    if (frame.notifyType === 'GROUP_JOIN_REQUEST') {
      const chat = activeChat();
      if (chat && chat.type === 'group' && String(chat.groupId) === String(frame.payload)) {
        loadGroupDetail(chat);
      }
    }
    if (frame.notifyType === 'GROUP_MUTE_ALL' || frame.notifyType === 'GROUP_MEMBER_MUTED'
        || frame.notifyType === 'GROUP_MEMBER_UNMUTED') {
      const chat = activeChat();
      if (chat && chat.type === 'group') loadGroupDetail(chat);
    }
  }


  return {
    refreshCount,
    open,
    handle: handleNotify,
    unread: () => notifyUnread,
    reset() {
      notifyUnread = 0;
      notifications = [];
    }
  };
}
