import { $, esc } from '../core/dom.js';
import { avatarHtml } from '../core/avatar.js';
import { formatListTime, firstChar, colorFor } from '../core/format.js';
import { showModal, showToast } from '../core/ui.js';

export function createGroupsFeature(deps) {
  const {
    state, groupCache, activeChat, openChat,
    render, renderDetail, renderListContent,
    refreshConversations, refreshContacts,
    applyGroupDetailToChat, removeChatLocally, closeModal, handleLoadError,
    setDetailOpen
  } = deps;

  let pendingInviteCode = '';

  function openCreateGroupModal() {
    const friends = state.contacts.friends;
    if (!friends.length) {
      showToast('先添加好友，再发起群聊');
      return;
    }
    showModal(
      '<h3>发起群聊</h3>' +
      '<form id="createGroupForm">' +
        '<div class="field"><label>群名称</label><input name="name" placeholder="给群聊起个名字" maxlength="64" required></div>' +
        '<div class="field"><label>入群方式</label><select name="joinMode">' +
          '<option value="FREE">自由加入（邀请链接可直接进群）</option>' +
          '<option value="APPROVAL">需要管理员审批</option></select></div>' +
        '<div class="field"><label>选择成员</label><div class="check-list">' +
          friends.map((friend) =>
            '<label class="check-row"><input type="checkbox" name="member" value="' + friend.id + '">' +
            avatarHtml(friend, 'sm') + '<span class="name">' + esc(friend.name) + '</span></label>').join('') +
        '</div></div>' +
        '<div class="modal-actions"><button type="button" class="btn-soft" data-action="modal-close">取消</button>' +
        '<button type="submit" class="btn-primary">创建群聊</button></div>' +
      '</form>'
    );
  }

  async function submitCreateGroup(form) {
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    const memberIds = data.getAll('member');
    const joinMode = String(data.get('joinMode') || 'FREE');
    if (!name) { showToast('请填写群名称'); return; }
    if (!memberIds.length) { showToast('请至少选择一位成员'); return; }
    try {
      const detail = await window.HCApi.request('/groups', {
        method: 'POST', body: { name, memberIds, joinMode }
      });
      groupCache.set(String(detail.conversationId), detail);
      closeModal();
      await Promise.all([refreshConversations(), refreshContacts()]);
      const chat = state.chats.find((item) => item.serverId === String(detail.conversationId));
      if (chat) {
        applyGroupDetailToChat(chat, detail);
        openChat(chat.id);
      } else {
        render();
      }
      showToast('群聊「' + name + '」创建成功');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openGroupByConversation(conversationId) {
    let chat = state.chats.find((item) => item.serverId === String(conversationId));
    if (!chat) {
      await refreshConversations().catch(() => {});
      chat = state.chats.find((item) => item.serverId === String(conversationId));
    }
    if (chat) openChat(chat.id);
    else showToast('群聊同步失败，请稍后重试');
  }

  function currentGroupChat() {
    const chat = activeChat();
    return chat && chat.type === 'group' && chat.groupId ? chat : null;
  }

  async function editGroupNotice() {
    const chat = currentGroupChat();
    if (!chat) return;
    if (chat.myRole !== 'OWNER' && chat.myRole !== 'ADMIN') {
      showToast('需要群主或管理员权限');
      return;
    }
    const value = prompt('修改群公告', chat.notice || '');
    if (value === null) return;
    try {
      const detail = await window.HCApi.request('/groups/' + chat.groupId, {
        method: 'PATCH', body: { notice: value.trim() }
      });
      applyGroupDetailToChat(chat, detail);
      renderDetail();
      showToast('群公告已更新');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function openAddGroupMembersModal() {
    const chat = currentGroupChat();
    if (!chat) return;
    const existing = new Set((chat.members || []).map((member) => String(member.id)));
    const friends = state.contacts.friends.filter((friend) => !existing.has(String(friend.id)));
    if (!friends.length) {
      showToast('没有可邀请的好友');
      return;
    }
    showModal(
      '<h3>邀请成员 · ' + esc(chat.name) + '</h3>' +
      '<form id="addGroupMembersForm" data-group="' + chat.groupId + '">' +
        '<div class="field"><label>选择好友</label><div class="check-list">' +
          friends.map((friend) =>
            '<label class="check-row"><input type="checkbox" name="member" value="' + friend.id + '">' +
            avatarHtml(friend, 'sm') + '<span class="name">' + esc(friend.name) + '</span></label>').join('') +
        '</div></div>' +
        '<div class="modal-actions"><button type="button" class="btn-soft" data-action="modal-close">取消</button>' +
        '<button type="submit" class="btn-primary">邀请</button></div>' +
      '</form>'
    );
  }

  async function submitAddGroupMembers(form) {
    const chat = currentGroupChat();
    const memberIds = new FormData(form).getAll('member');
    if (!chat || !memberIds.length) {
      showToast('请选择要邀请的成员');
      return;
    }
    try {
      const detail = await window.HCApi.request('/groups/' + form.dataset.group + '/members', {
        method: 'POST', body: { memberIds }
      });
      applyGroupDetailToChat(chat, detail);
      closeModal();
      await refreshConversations();
      renderDetail();
      showToast('成员已加入群聊');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function leaveGroup() {
    const chat = currentGroupChat();
    if (!chat) return;
    if (chat.myRole === 'OWNER') {
      showToast('请先转让群主后再退群');
      return;
    }
    if (!confirm('确定退出群聊「' + chat.name + '」吗？')) return;
    try {
      await window.HCApi.request('/groups/' + chat.groupId + '/members/' + state.me.id, { method: 'DELETE' });
      setDetailOpen(false);
      await Promise.all([refreshConversations(), refreshContacts()]);
      render();
      showToast('已退出群聊');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function transferGroupOwner(userId) {
    const chat = currentGroupChat();
    if (!chat) return;
    const member = (chat.members || []).find((item) => String(item.id) === String(userId));
    if (!member) return;
    if (!confirm('把群主转让给「' + member.name + '」？转让后你将成为管理员')) return;
    try {
      const detail = await window.HCApi.request('/groups/' + chat.groupId + '/owner', {
        method: 'PATCH', body: { userId }
      });
      applyGroupDetailToChat(chat, detail);
      renderDetail();
      renderListContent();
      showToast('群主已转让');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function dissolveGroup() {
    const chat = currentGroupChat();
    if (!chat) return;
    if (!confirm('确定解散群聊「' + chat.name + '」？所有成员都会被移出，且无法恢复')) return;
    try {
      await window.HCApi.request('/groups/' + chat.groupId, { method: 'DELETE' });
      setDetailOpen(false);
      removeChatLocally(chat.id);
      await Promise.all([refreshConversations(), refreshContacts()]);
      render();
      showToast('群聊已解散');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function editGroupAvatar() {
    const chat = currentGroupChat();
    if (!chat) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.jpg,.jpeg,.png,.webp,.gif';
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const form = new FormData();
      form.append('file', file);
      form.append('purpose', 'AVATAR');
      try {
        const uploaded = await window.HCApi.request('/files/upload', {
          method: 'POST', body: form
        });
        const detail = await window.HCApi.request('/groups/' + chat.groupId, {
          method: 'PATCH', body: { avatarUrl: uploaded.url }
        });
        applyGroupDetailToChat(chat, detail);
        renderDetail();
        renderListContent();
        showToast('群头像已更新');
      } catch (e) {
        handleLoadError(e);
      }
    };
    input.click();
  }

  async function editGroupMaxMembers() {
    const chat = currentGroupChat();
    if (!chat || chat.myRole !== 'OWNER') return;
    const value = prompt('群成员上限（2-500）', String(chat.maxMembers || 100));
    if (value === null) return;
    const maxMembers = Number(value);
    if (!Number.isInteger(maxMembers) || maxMembers < 2 || maxMembers > 500) {
      showToast('请输入 2-500 之间的整数');
      return;
    }
    try {
      const detail = await window.HCApi.request('/groups/' + chat.groupId, {
        method: 'PATCH', body: { maxMembers }
      });
      applyGroupDetailToChat(chat, detail);
      renderDetail();
      showToast('群成员上限已更新');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function kickGroupMember(userId) {
    const chat = currentGroupChat();
    if (!chat) return;
    if (!confirm('确定将该成员移出群聊吗？')) return;
    try {
      await window.HCApi.request('/groups/' + chat.groupId + '/members/' + userId, { method: 'DELETE' });
      const detail = await window.HCApi.request('/groups/' + chat.groupId);
      applyGroupDetailToChat(chat, detail);
      await refreshConversations();
      renderDetail();
      showToast('已移除成员');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function setGroupRole(userId, role) {
    const chat = currentGroupChat();
    if (!chat) return;
    try {
      const detail = await window.HCApi.request(
        '/groups/' + chat.groupId + '/members/' + userId + '/role',
        { method: 'PATCH', body: { role } });
      applyGroupDetailToChat(chat, detail);
      renderDetail();
      showToast(role === 'ADMIN' ? '已设为管理员' : '已取消管理员');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function toggleGroupJoinMode() {
    const chat = currentGroupChat();
    if (!chat) return;
    const next = chat.joinMode === 'APPROVAL' ? 'FREE' : 'APPROVAL';
    try {
      const detail = await window.HCApi.request('/groups/' + chat.groupId, {
        method: 'PATCH', body: { joinMode: next }
      });
      applyGroupDetailToChat(chat, detail);
      renderDetail();
      showToast(next === 'APPROVAL' ? '已开启入群审批' : '已关闭入群审批');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function toggleGroupMuteAll() {
    const chat = currentGroupChat();
    if (!chat) return;
    const next = !chat.muteAll;
    try {
      const detail = await window.HCApi.request('/groups/' + chat.groupId, {
        method: 'PATCH', body: { muteAll: next }
      });
      applyGroupDetailToChat(chat, detail);
      renderDetail();
      render();
      showToast(next ? '已开启全员禁言' : '已关闭全员禁言');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function openMuteMemberModal(userId) {
    const chat = currentGroupChat();
    if (!chat) return;
    const member = (chat.members || []).find((item) => String(item.id) === String(userId));
    if (!member) return;
    showModal('<h3>禁言 ' + esc(member.name) + '</h3>' +
      '<div class="field"><label>禁言时长</label><select id="muteDuration">' +
        '<option value="600">10 分钟</option><option value="3600" selected>1 小时</option>' +
        '<option value="86400">1 天</option><option value="604800">7 天</option></select></div>' +
      '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">取消</button>' +
        '<button class="btn-primary" data-action="group-mute-confirm" data-user-id="' + member.id +
        '">确认禁言</button></div>');
  }

  async function muteGroupMember(userId, durationSeconds) {
    const chat = currentGroupChat();
    if (!chat) return;
    try {
      const detail = await window.HCApi.request(
        '/groups/' + chat.groupId + '/members/' + userId + '/mute',
        { method: 'POST', body: { durationSeconds: Number(durationSeconds) } });
      applyGroupDetailToChat(chat, detail);
      closeModal();
      renderDetail();
      showToast('已禁言该成员');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function unmuteGroupMember(userId) {
    const chat = currentGroupChat();
    if (!chat) return;
    try {
      const detail = await window.HCApi.request(
        '/groups/' + chat.groupId + '/members/' + userId + '/mute', { method: 'DELETE' });
      applyGroupDetailToChat(chat, detail);
      renderDetail();
      showToast('已解除禁言');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openGroupInviteModal() {
    const chat = currentGroupChat();
    if (!chat) return;
    try {
      const invite = await window.HCApi.request('/groups/' + chat.groupId + '/invites', {
        method: 'POST', body: { expireHours: 168, maxUses: 100 }
      });
      showModal('<h3>邀请加入「' + esc(chat.name) + '」</h3>' +
        (invite.qrDataUrl
          ? '<div class="invite-qr"><img src="' + invite.qrDataUrl + '" alt="群邀请二维码"></div>'
          : '') +
        '<div class="field"><label>邀请链接</label>' +
          '<input id="groupInviteUrl" value="' + esc(invite.url) + '" readonly></div>' +
        '<div class="invite-meta">有效期至 ' + esc(formatListTime(invite.expireAt)) +
          ' · 最多 ' + esc(String(invite.maxUses || '不限')) + ' 人</div>' +
        '<div class="modal-actions">' +
          '<button class="btn-soft" data-action="copy-invite" data-url="' + esc(invite.url) + '">复制链接</button>' +
          '<button class="btn-primary" data-action="modal-close">关闭</button></div>');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function copyInviteLink(url) {
    const done = () => showToast('邀请链接已复制');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(() => {
        const input = $('#groupInviteUrl');
        if (input) { input.select(); document.execCommand('copy'); done(); }
      });
    } else {
      const input = $('#groupInviteUrl');
      if (input) { input.select(); document.execCommand('copy'); done(); }
    }
  }

  async function openJoinRequestsModal() {
    const chat = currentGroupChat();
    if (!chat) return;
    try {
      const requests = await window.HCApi.request('/groups/' + chat.groupId + '/join-requests');
      const rows = (requests || []).length
        ? requests.map((request) =>
            '<div class="request-row">' +
              '<div class="avatar sm" style="background:var(--panel-3);color:var(--text)">' +
                esc(firstChar(request.nickname || request.username || '?')) + '</div>' +
              '<div class="request-info"><div class="request-name">' +
                esc(request.nickname || request.username || request.userId) + '</div>' +
                '<div class="request-msg">' + esc(request.message || '申请加入群聊') + ' · ' +
                esc(formatListTime(request.createdAt)) + '</div></div>' +
              '<div class="request-actions">' +
                '<button class="btn-soft" data-action="review-join-request" data-group="' + chat.groupId +
                '" data-request="' + request.id + '" data-decision="reject">拒绝</button>' +
                '<button class="btn-primary" data-action="review-join-request" data-group="' + chat.groupId +
                '" data-request="' + request.id + '" data-decision="approve">同意</button>' +
              '</div></div>').join('')
        : '<div class="empty" style="padding:20px"><div class="empty-icon">📭</div>暂无待审批申请</div>';
      showModal('<h3>入群申请</h3>' + rows +
        '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">关闭</button></div>');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function reviewJoinRequest(groupId, requestId, decision) {
    try {
      await window.HCApi.request('/groups/' + groupId + '/join-requests/' + requestId + '/' + decision,
        { method: 'POST' });
      const chat = currentGroupChat();
      if (chat && String(chat.groupId) === String(groupId)) {
        const detail = await window.HCApi.request('/groups/' + groupId);
        applyGroupDetailToChat(chat, detail);
        renderDetail();
      }
      await refreshConversations();
      showToast(decision === 'approve' ? '已通过申请' : '已拒绝申请');
      await openJoinRequestsModal();
    } catch (e) {
      handleLoadError(e);
    }
  }

  function captureInviteCode() {
    try {
      const code = new URLSearchParams(window.location.search).get('join');
      if (code) pendingInviteCode = code.trim();
    } catch (e) { /* ignore */ }
  }

  function clearInviteQuery() {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('join');
      window.history.replaceState(window.history.state || {}, '', url.pathname + (url.search || '') + url.hash);
    } catch (e) { /* ignore */ }
    pendingInviteCode = '';
  }

  async function handlePendingInvite() {
    if (!pendingInviteCode || !state.loggedIn) return;
    const code = pendingInviteCode;
    try {
      const preview = await window.HCApi.request('/groups/invites/' + encodeURIComponent(code));
      clearInviteQuery();
      if (preview.member) {
        await refreshConversations();
        await openGroupByConversation(preview.conversationId);
        return;
      }
      showModal('<h3>群聊邀请</h3>' +
        '<div class="invite-preview">' +
          '<div class="avatar lg" style="background:' + colorFor(preview.groupId) + '">👥</div>' +
          '<div class="detail-name">' + esc(preview.name) + '</div>' +
          '<div class="detail-id">' + esc(preview.ownerName || '') + ' · ' + preview.memberCount + ' 位成员</div>' +
          '<div class="invite-meta">' + (preview.joinMode === 'APPROVAL' ? '需要管理员审批' : '可直接加入') + '</div>' +
        '</div>' +
        '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">暂不加入</button>' +
          '<button class="btn-primary" data-action="join-invite" data-code="' + esc(code) + '">' +
          (preview.joinMode === 'APPROVAL' ? '申请加入' : '加入群聊') + '</button></div>');
    } catch (e) {
      clearInviteQuery();
      showToast(e.message || '邀请链接无效');
    }
  }

  async function joinGroupByInvite(code) {
    try {
      const result = await window.HCApi.request(
        '/groups/invites/' + encodeURIComponent(code) + '/join',
        { method: 'POST', body: {} });
      closeModal();
      if (result.result === 'PENDING') {
        showToast('入群申请已提交，等待管理员审批');
        return;
      }
      await Promise.all([refreshConversations(), refreshContacts()]);
      await openGroupByConversation(result.conversationId);
      showToast('已加入群聊');
    } catch (e) {
      handleLoadError(e);
    }
  }


  return {
    openCreateModal: openCreateGroupModal,
    submitCreate: submitCreateGroup,
    openByConversation: openGroupByConversation,
    editNotice: editGroupNotice,
    openAddMembersModal: openAddGroupMembersModal,
    submitAddMembers: submitAddGroupMembers,
    leave: leaveGroup,
    transferOwner: transferGroupOwner,
    dissolve: dissolveGroup,
    editAvatar: editGroupAvatar,
    editMaxMembers: editGroupMaxMembers,
    kickMember: kickGroupMember,
    setRole: setGroupRole,
    toggleJoinMode: toggleGroupJoinMode,
    toggleMuteAll: toggleGroupMuteAll,
    openMuteModal: openMuteMemberModal,
    muteMember: muteGroupMember,
    unmuteMember: unmuteGroupMember,
    openInviteModal: openGroupInviteModal,
    copyInvite: copyInviteLink,
    openJoinRequests: openJoinRequestsModal,
    reviewJoinRequest,
    joinByInvite: joinGroupByInvite,
    captureInviteCode,
    handlePendingInvite
  };
}
