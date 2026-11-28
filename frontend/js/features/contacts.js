import { $, esc } from '../core/dom.js';
import { avatarHtml } from '../core/avatar.js';
import { firstChar, colorFor, formatListTime } from '../core/format.js';
import { showModal, showToast } from '../core/ui.js';

export function createContactsFeature(deps) {
  const {
    state, getSelectedContactId, setSelectedContactId, presenceLabel,
    openChat, render, refreshContacts, refreshConversations,
    showModalCompat, closeModal, handleLoadError, isSettingsView
  } = deps;

  function contactsViewHtml() {
    const selectedId = getSelectedContactId();
    const friend = selectedId
      ? state.contacts.friends.find((item) => String(item.id) === String(selectedId))
      : null;
    const header = '<header class="chat-head"><div class="chat-head-left">' +
      '<button class="icon-btn mobile-back" data-action="mobile-back" aria-label="返回">‹</button>' +
      '<div class="who">' +
      '<div class="who-text"><div class="who-name">通讯录</div><div class="who-sub">' +
      state.contacts.friends.length + ' 位好友 · ' + state.contacts.requests.length + ' 条新申请</div></div></div></div>' +
      '<div class="chat-actions"><button class="icon-btn" data-action="add-friend" title="添加好友"><svg><use href="#i-user-plus"/></svg></button></div></header>';

    if (!friend) {
      return '<div class="contact-view">' + header + '<div class="contact-scroll">' +
        '<div class="empty" style="padding-top:120px"><div class="empty-icon">👥</div>从左侧选择一位好友，查看资料</div>' +
      '</div></div>';
    }

    const black = state.blacklist.includes(String(friend.id));
    return '<div class="contact-view">' + header + '<div class="contact-scroll">' +
      '<div class="contact-hero">' +
        avatarHtml(friend, 'lg') +
        '<div class="contact-name">' + esc(friend.name) + '</div>' +
        '<div class="contact-id">HelloChat ID: ' + esc(friend.id) + (friend.username ? ' · @' + esc(friend.username) : '') + '</div>' +
        '<div class="contact-sig">' + esc(friend.signature || '这个人很懒，什么都没写') + '</div>' +
        '<div style="display:flex;gap:6px;margin-top:2px;flex-wrap:wrap;justify-content:center">' +
          '<span class="tag ' + (friend.presence === 'OFFLINE' ? 'gray' : '') + '">' +
            esc(presenceLabel(friend.presence)) + '</span>' +
          (friend.starred ? '<span class="tag">★ 星标好友</span>' : '') +
          (black ? '<span class="tag red">已加入黑名单</span>' : '') +
          (friend.tags || []).map((tag) => '<span class="tag gray">' + esc(tag.name) + '</span>').join('') +
        '</div>' +
        '<div class="contact-actions">' +
          '<button class="btn-primary" data-action="chat-with-contact" data-friend="' + friend.id + '">发消息</button>' +
          '<button class="btn-soft" data-action="toggle-friend-star" data-friend="' + friend.id + '">' +
            (friend.starred ? '取消星标' : '设为星标') + '</button>' +
          '<button class="btn-soft" data-action="manage-friend-tags" data-friend="' + friend.id + '">分组/标签</button>' +
        '</div>' +
      '</div>' +
      '<div class="setting-card">' +
        '<h4>好友资料</h4>' +
        '<div class="setting-row"><div><div class="setting-label">用户名</div><div class="setting-sub">@' + esc(friend.username || '-') + '</div></div>' +
          '<button class="btn-soft" data-action="set-remark" data-friend="' + friend.id + '">设置备注</button></div>' +
        '<div class="setting-row"><div><div class="setting-label">个性签名</div><div class="setting-sub">' + esc(friend.signature || '暂无') + '</div></div></div>' +
        '<div class="setting-row"><div><div class="setting-label">拉黑与删除</div><div class="setting-sub">拉黑后双方无法互发消息；删除后会话仍保留</div></div>' +
          '<div style="display:flex;gap:8px">' +
            '<button class="btn-soft danger" data-action="blacklist-contact" data-friend="' + friend.id + '">' + (black ? '移出黑名单' : '加入黑名单') + '</button>' +
            '<button class="btn-soft danger" data-action="delete-friend" data-friend="' + friend.id + '">删除好友</button>' +
          '</div></div>' +
      '</div>' +
    '</div></div>';
  }


  /* ---------------- 联系人操作 ---------------- */
  async function chatWithContact(friendId) {
    try {
      const conversation = await window.HCApi.request('/conversations/single', {
        method: 'POST', body: { peerUserId: friendId }
      });
      await refreshConversations();
      const chat = state.chats.find((item) => item.serverId === String(conversation.conversationId));
      if (chat) {
        openChat(chat.id);
      } else {
        render();
      }
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function toggleBlacklist(friendId) {
    const black = state.blacklist.includes(String(friendId));
    try {
      if (black) {
        await window.HCApi.request('/blacklist/' + friendId, { method: 'DELETE' });
      } else {
        await window.HCApi.request('/blacklist/' + friendId, { method: 'POST' });
      }
      await refreshContacts();
      render();
      showToast(black ? '已移出黑名单' : '已加入黑名单');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteFriend(friendId) {
    const friend = state.contacts.friends.find((item) => String(item.id) === String(friendId));
    if (!friend) return;
    if (!confirm('确定删除好友「' + friend.name + '」吗？')) return;
    try {
      await window.HCApi.request('/friends/' + friendId, { method: 'DELETE' });
      if (String(getSelectedContactId()) === String(friendId)) setSelectedContactId(null);
      await Promise.all([refreshContacts(), refreshConversations()]);
      render();
      showToast('已删除好友');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function setFriendRemark(friendId) {
    const friend = state.contacts.friends.find((item) => String(item.id) === String(friendId));
    if (!friend) return;
    const value = prompt('设置好友备注（留空恢复昵称）', friend.remark || '');
    if (value === null) return;
    try {
      await window.HCApi.request('/friends/' + friendId, {
        method: 'PATCH', body: { remark: value.trim() }
      });
      await refreshContacts();
      render();
      showToast('备注已更新');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function toggleFriendStar(friendId) {
    const friend = state.contacts.friends.find((item) => String(item.id) === String(friendId));
    if (!friend) return;
    try {
      await window.HCApi.request('/friends/' + friendId, {
        method: 'PATCH', body: { starred: !friend.starred }
      });
      await refreshContacts();
      render();
      showToast(friend.starred ? '已取消星标' : '已设为星标');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function manageFriendTags(friendId) {
    const friend = state.contacts.friends.find((item) => String(item.id) === String(friendId));
    if (!friend) return;
    try {
      const tags = await window.HCApi.request('/friend-tags');
      const current = new Set((friend.tags || []).map((tag) => String(tag.id)));
      const tagRows = (tags || []).length
        ? tags.map((tag) =>
            '<div class="friend-tag-row"><label class="check-row"><input type="checkbox" name="tag" value="' +
              tag.id + '"' + (current.has(String(tag.id)) ? ' checked' : '') +
              '><span class="name">' + esc(tag.name) + '</span></label>' +
              '<button type="button" class="btn-soft danger sm" data-action="delete-friend-tag" data-tag="' +
              tag.id + '" data-friend="' + friendId + '">删除</button></div>').join('')
        : '<div class="kb-hint">还没有标签，先创建一个分类。</div>';
      showModal('<h3>好友分组/标签 · ' + esc(friend.name) + '</h3>' +
        '<form id="friendTagsForm" data-friend="' + friendId + '">' +
          '<div class="check-list">' + tagRows + '</div>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn-soft" data-action="create-friend-tag" data-friend="' +
              friendId + '">新建标签</button>' +
            '<button type="button" class="btn-soft" data-action="modal-close">取消</button>' +
            '<button type="submit" class="btn-primary">保存</button>' +
          '</div>' +
        '</form>');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function createFriendTag(friendId) {
    const value = prompt('新标签名称', '');
    if (value === null) return;
    const name = value.trim();
    if (!name) {
      showToast('标签名称不能为空');
      return;
    }
    try {
      await window.HCApi.request('/friend-tags', { method: 'POST', body: { name } });
      await manageFriendTags(friendId);
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteFriendTag(tagId, friendId) {
    if (!confirm('删除这个标签？所有好友上的该标签都会移除')) return;
    try {
      await window.HCApi.request('/friend-tags/' + tagId, { method: 'DELETE' });
      await refreshContacts();
      await manageFriendTags(friendId);
      showToast('标签已删除');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function submitFriendTags(form) {
    const friendId = form.dataset.friend;
    const tagIds = Array.from(form.querySelectorAll('input[name="tag"]:checked'))
      .map((input) => input.value);
    try {
      await window.HCApi.request('/friends/' + friendId + '/tags', {
        method: 'PUT', body: { tagIds }
      });
      closeModal();
      await refreshContacts();
      render();
      showToast('标签已保存');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openSessions() {
    try {
      const sessions = await window.HCApi.request('/auth/sessions');
      const rows = (sessions || []).length
        ? sessions.map((session) =>
            '<div class="favorite-row"><div class="favorite-main">' +
              '<div class="favorite-meta">' + esc(session.deviceName || '未知设备') +
                (session.current ? ' <span class="tag">当前设备</span>' : '') + '</div>' +
              '<div class="favorite-text">' + esc(session.ip || '未知 IP') + ' · ' +
                '最近活跃 ' + esc(formatListTime(session.lastSeenAt)) + '</div>' +
            '</div>' +
            (session.current ? '<span class="tag gray">当前</span>' :
              '<button class="btn-soft danger" data-action="revoke-session" data-id="' +
                esc(session.sessionId) + '">下线</button>') +
            '</div>').join('')
        : '<div class="empty" style="padding:18px">暂无登录设备</div>';
      showModal('<h3>登录设备</h3><div class="favorite-list">' + rows + '</div>' +
        '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">关闭</button></div>');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function revokeSession(sessionId) {
    if (!confirm('让这个设备下线？该设备需要重新登录')) return;
    try {
      await window.HCApi.request('/auth/sessions/' + encodeURIComponent(sessionId),
        { method: 'DELETE' });
      showToast('设备已下线');
      await openSessions();
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function togglePresenceMode() {
    const next = state.me.presenceMode === 'BUSY' ? 'ONLINE' : 'BUSY';
    try {
      const me = await window.HCApi.request('/presence', {
        method: 'PATCH', body: { mode: next }
      });
      state.me.presenceMode = me.presenceMode || next;
      if (isSettingsView()) render();
      showToast(state.me.presenceMode === 'BUSY' ? '已切换为忙碌' : '已切换为在线');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function acceptRequest(requestId) {
    try {
      await window.HCApi.request('/friends/requests/' + requestId + '/accept', { method: 'POST' });
      await refreshContacts();
      closeModal();
      render();
      showToast('已添加好友');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function rejectRequest(requestId) {
    try {
      await window.HCApi.request('/friends/requests/' + requestId + '/reject', { method: 'POST' });
      await refreshContacts();
      closeModal();
      render();
      showToast('已拒绝好友申请');
    } catch (e) {
      handleLoadError(e);
    }
  }


  function openRequestsModal() {
    const requests = state.contacts.requests;
    showModal(
      '<h3>新的朋友</h3>' +
      (requests.length
        ? requests.map((request) =>
            '<div class="request-row">' + avatarHtml(request, 'sm') +
              '<div class="request-info"><div class="request-name">' + esc(request.name) + '</div>' +
              '<div class="request-msg">' + esc(request.message || '请求添加你为好友') + ' · ' + esc(request.time) + '</div></div>' +
              '<div class="request-actions">' +
                '<button class="btn-soft" data-action="reject-request" data-request="' + request.id + '">拒绝</button>' +
                '<button class="btn-primary" data-action="accept-request" data-request="' + request.id + '">接受</button>' +
              '</div></div>').join('')
        : '<div class="empty"><div class="empty-icon">📭</div>暂无新的好友申请</div>') +
      '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">关闭</button></div>'
    );
  }

  function openAddFriendModal() {
    showModal(
      '<h3>添加好友</h3>' +
      '<form id="addFriendForm">' +
        '<div class="field"><label>搜索用户名 / 昵称</label>' +
          '<div style="display:flex;gap:8px"><input name="keyword" placeholder="输入关键词" required style="flex:1">' +
          '<button class="btn-primary" type="submit" style="padding:10px 18px">搜索</button></div>' +
        '</div>' +
      '</form>' +
      '<div id="userSearchResults" class="search-results"></div>'
    );
  }

  async function searchUsers(keyword) {
    const box = $('#userSearchResults');
    if (!box) return;
    box.innerHTML = '<div class="empty" style="padding:16px">搜索中…</div>';
    try {
      const users = await window.HCApi.request('/users/search?keyword=' + encodeURIComponent(keyword));
      if (!users || !users.length) {
        box.innerHTML = '<div class="empty" style="padding:16px">没有找到用户</div>';
        return;
      }
      box.innerHTML = users.map((user) => {
        const name = user.nickname || user.username;
        return '<div class="request-row">' + avatarHtml({ emoji: firstChar(name), color: colorFor(user.id) }, 'sm') +
          '<div class="request-info"><div class="request-name">' + esc(name) + '</div>' +
          '<div class="request-msg">@' + esc(user.username) + '</div></div>' +
          '<div class="request-actions"><button class="btn-primary" data-action="send-friend-request" ' +
          'data-user-id="' + esc(user.id) + '" data-name="' + esc(name) + '">添加</button></div></div>';
      }).join('');
    } catch (e) {
      box.innerHTML = '<div class="empty" style="padding:16px">' + esc(e.message || '搜索失败') + '</div>';
    }
  }

  async function sendFriendRequest(userId, button) {
    try {
      await window.HCApi.request('/friends/requests', {
        method: 'POST', body: { toUserId: userId, message: '你好，我是 HelloChat 用户' }
      });
      if (button) {
        button.disabled = true;
        button.textContent = '已发送';
      }
      showToast('好友申请已发送');
    } catch (e) {
      handleLoadError(e);
    }
  }


  return {
    viewHtml: contactsViewHtml,
    openRequests: openRequestsModal,
    openAddFriend: openAddFriendModal,
    searchUsers,
    sendRequest: sendFriendRequest,
    acceptRequest,
    rejectRequest,
    chat: chatWithContact,
    toggleBlacklist,
    deleteFriend,
    setRemark: setFriendRemark,
    toggleStar: toggleFriendStar,
    manageTags: manageFriendTags,
    createTag: createFriendTag,
    deleteTag: deleteFriendTag,
    submitTags: submitFriendTags,
    openSessions,
    revokeSession,
    togglePresence: togglePresenceMode
  };
}
