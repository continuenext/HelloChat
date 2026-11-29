/* =========================================================
   HelloChat Web 客户端（M1）
   - 认证 / 会话 / 好友 / 黑名单 / 单聊：真实后端
   - 实时消息：WebSocket + ACK / DELIVERED / READ + 断线重连
   - AI 助手、朋友圈、红包、通话：本地演示（后续里程碑接入）
   ========================================================= */
import { $, $$, esc, uid, pick, timeNow } from './core/dom.js';
import { IMG_GRADS, ME_COLOR } from './core/constants.js';
import {
  firstChar, colorFor, parseServerTime, formatTime, formatListTime, formatBytes
} from './core/format.js';
import { showModal, showToast } from './core/ui.js';
import { citationHtml } from './core/citations.js';
import { createAiFeature } from './features/ai.js';
import { createKnowledgeFeature } from './features/knowledge.js';
import { createMomentsFeature } from './features/moments.js';
import { createNotificationFeature } from './features/notifications.js';
import { createGroupsFeature } from './features/groups.js';
import { createContactsFeature } from './features/contacts.js';
import { createSessionFeature } from './features/session.js';
import { createSettingsFeature } from './features/settings.js';
import { createNavigationFeature } from './features/navigation.js';
import { avatarHtml } from './core/avatar.js';
import { downloadImage, openImagePreview } from './core/media.js';
import { createCallFeature } from './features/call.js';
import { createEmojiFeature } from './features/emoji.js';
import {
  defaultAiMessages, loadLocal, saveLocalData,
  loadDeletedMessages, saveDeletedMessagesData, messageStorageBucket as storageBucket, messageKey
} from './core/storage.js';

(() => {
  'use strict';

  const callFeature = createCallFeature();
  const emojiFeature = createEmojiFeature();


  let local = loadLocal();
  let deletedMessages = loadDeletedMessages();

  function saveDeletedMessages() {
    saveDeletedMessagesData(deletedMessages);
  }

  function saveLocal() {
    saveLocalData(local);
  }

  function messageBucket(chat) {
    return storageBucket(state.me && state.me.id, chat);
  }

  function isMessageDeleted(chat, message) {
    const bucket = deletedMessages[messageBucket(chat)];
    return Boolean(bucket && bucket.includes(messageKey(message)));
  }

  function filterDeletedMessages(chat, messages) {
    return (messages || []).filter((message) => !isMessageDeleted(chat, message));
  }

  function markMessageDeleted(chat, message) {
    const key = messageKey(message);
    if (!key) return;
    const bucketKey = messageBucket(chat);
    const bucket = Array.isArray(deletedMessages[bucketKey])
      ? deletedMessages[bucketKey] : [];
    if (!bucket.includes(key)) {
      bucket.push(key);
      if (bucket.length > 2000) bucket.splice(0, bucket.length - 2000);
      deletedMessages[bucketKey] = bucket;
      saveDeletedMessages();
    }
  }

  /* ---------------- 应用状态 ---------------- */
  const state = {
    loggedIn: false,
    theme: local.theme,
    me: {
      id: '', username: '', name: '我', emoji: local.meEmoji || '🐳',
      color: ME_COLOR, signature: ''
    },
    chats: [],
    contacts: { friends: [], requests: [], groups: [] },
    blacklist: [],
    blacklistUsers: [],
    wallet: { balanceCents: 0, loaded: false },
    activeChat: null,
    settings: { notifications: local.notifications !== false }
  };

  const server = { me: null, conversations: [], friends: [], requests: [], blacklist: [], groups: [] };
  const messageCache = new Map();
  const historyCursors = new Map();
  const groupCache = new Map();
  const loadingConversations = new Set();

  let view = 'chats';
  let listQuery = '';
  let selectedContactId = null;
  let detailOpen = false;
  let mobileContentOpen = false;
  let loginMode = 'login';
  let lastLoginAccount = '';
  let lastLoginPassword = '';
  const LOGIN_DRAFT_KEY = 'hellochat_login_draft_v1';

  function restoreLoginDraft() {
    try {
      // 优先使用持久草稿：退出登录或重新打开页面后仍能带回账号密码。
      const raw = window.localStorage.getItem(LOGIN_DRAFT_KEY)
        || window.sessionStorage.getItem(LOGIN_DRAFT_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw);
      lastLoginAccount = draft.account || '';
      lastLoginPassword = draft.password || '';
      if (lastLoginAccount || lastLoginPassword) {
        window.localStorage.setItem(LOGIN_DRAFT_KEY, raw);
      }
    } catch (e) { /* storage unavailable */ }
  }

  function saveLoginDraft(account, password) {
    lastLoginAccount = account;
    lastLoginPassword = password;
    const raw = JSON.stringify({ account, password });
    try {
      window.localStorage.setItem(LOGIN_DRAFT_KEY, raw);
    } catch (e) { /* localStorage unavailable */ }
    try {
      window.sessionStorage.setItem(LOGIN_DRAFT_KEY, raw);
    } catch (e) { /* sessionStorage unavailable */ }
  }
  let wsClient = null;
  let wsStatus = 'offline';
  let wsEverConnected = false;
  const messageSelection = { active: false, chatId: null, keys: new Set() };
  let forwardingSelected = false;
  let lastMessageTap = null;

  function closeSession(message, revokeOnServer) {
    if (sessionFeature.isClosing() || !state.loggedIn) return;
    sessionFeature.beginClose();
    sessionFeature.stop();
    const finish = () => {
      resetClientSession();
      showToast(message);
      sessionFeature.endClose();
    };
    if (revokeOnServer) {
      window.HCApi.logout().finally(finish);
    } else {
      window.HCApi.clear();
      finish();
    }
  }

  function resetClientSession() {
    navigationFeature.stop();
    if (wsClient) wsClient.close();
    wsClient = null;
    wsStatus = 'offline';
    wsEverConnected = false;
    messageCache.clear();
    historyCursors.clear();
    groupCache.clear();
    stopPresencePolling();
    resetMessageSelection();
    closeModal();
    callFeature.close();
    notificationFeature.reset();
    momentsFeature.reset();
    // 退出后重新登录必须回到消息主页，不能停留在退出前的设置/朋友圈等页面。
    view = 'chats';
    listQuery = '';
    selectedContactId = null;
    detailOpen = false;
    mobileContentOpen = false;
    forwardingSelected = false;
    lastMessageTap = null;
    aiFeature.reset();
    knowledgeFeature.reset();
    state.loggedIn = false;
    state.activeChat = null;
    state.chats = [];
    state.contacts = { friends: [], requests: [], groups: [] };
    state.blacklist = [];
    state.blacklistUsers = [];
    state.wallet = { balanceCents: 0, loaded: false };
    server.conversations = [];
    server.friends = [];
    server.requests = [];
    server.blacklist = [];
    server.groups = [];
    render();
  }

  /* ---------------- 数据映射 ---------------- */
  function parseMessageExtra(value) {
    if (!value) return {};
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function mapServerMessage(message) {
    const self = String(message.senderId) === String(state.me.id);
    const extra = parseMessageExtra(message.extra);
    const base = {
      id: 'm_' + message.id,
      serverMsgId: String(message.id),
      clientMsgId: message.clientMsgId,
      senderId: message.senderId == null ? '' : String(message.senderId),
      seq: Number(message.seq),
      self,
      time: formatTime(message.createdAt),
      createdAt: message.createdAt,
      status: self ? '已发送' : undefined,
      recalled: Boolean(message.recalled),
      quote: extra.quote || null,
      mentions: extra.mentions || [],
      forwardedFrom: extra.forwardedFrom || null
    };
    if (base.recalled) {
      return Object.assign(base, { type: 'text', text: '' });
    }
    if (message.type === 'REDPACKET') {
      let packet = {
        packetId: null, blessing: '恭喜发财，大吉大利', type: 'LUCKY',
        count: 0, totalAmountCents: 0, claimed: false
      };
      try {
        const parsed = JSON.parse(message.content);
        packet = {
          packetId: parsed.packetId == null ? null : String(parsed.packetId),
          blessing: parsed.blessing || packet.blessing,
          type: parsed.type || 'LUCKY',
          count: Number(parsed.count || 0),
          totalAmountCents: Number(parsed.totalAmountCents || 0),
          claimed: false
        };
      } catch (e) { /* keep defaults */ }
      return Object.assign(base, { type: 'redpacket', text: packet.blessing, packet });
    }
    if (message.type === 'IMAGE' || message.type === 'FILE') {
      let attachment = {};
      try { attachment = JSON.parse(message.content) || {}; } catch (e) { /* ignore */ }
      if (message.type === 'IMAGE') {
        return Object.assign(base, {
          type: 'image',
          imageUrl: attachment.url || '',
          label: attachment.fileName || '图片',
          fileSize: formatBytes(attachment.sizeBytes)
        });
      }
      return Object.assign(base, {
        type: 'file',
        fileUrl: attachment.url || '',
        fileName: attachment.fileName || '文件',
        fileSize: formatBytes(attachment.sizeBytes)
      });
    }
    return Object.assign(base, { type: 'text', text: message.content });
  }

  function mapGroupMembers(members) {
    return (members || []).map((member) => {
      const name = member.nickname || member.username || '群成员';
      return {
        id: String(member.userId),
        name,
        username: member.username || '',
        role: member.role || 'MEMBER',
        muteUntil: member.muteUntil || null,
        avatarUrl: member.avatarUrl || '',
        emoji: firstChar(name),
        color: colorFor(member.userId),
        signature: ''
      };
    });
  }

  function groupRoleName(role) {
    if (role === 'OWNER') return '群主';
    if (role === 'ADMIN') return '管理员';
    return '成员';
  }

  function lastMessagePreview(last) {
    if (!last) return '还没有消息，打个招呼吧';
    if (last.recalled) return '[消息已撤回]';
    if (last.type === 'TEXT') {
      const prefix = String(last.senderId) === String(state.me.id) ? '我: ' : '';
      return prefix + last.content;
    }
    if (last.type === 'REDPACKET') {
      try {
        const packet = JSON.parse(last.content);
        return '[红包] ' + (packet.blessing || '恭喜发财');
      } catch (e) {
        return '[红包]';
      }
    }
    if (last.type === 'IMAGE') return '[图片]';
    if (last.type === 'FILE') {
      try {
        return '[文件] ' + (JSON.parse(last.content).fileName || '');
      } catch (e) {
        return '[文件]';
      }
    }
    return '[' + (last.type || '消息') + ']';
  }

  function conversationToChat(conversation) {
    const convId = String(conversation.conversationId);
    const cachedGroup = groupCache.get(convId);
    if (conversation.type === 'GROUP') {
      const name = (cachedGroup && cachedGroup.name) || conversation.name || '群聊';
      return {
        id: 'srv_' + convId,
        serverId: convId,
        server: true,
        type: 'group',
        name,
        username: '',
        peerId: '',
        emoji: '👥',
        color: colorFor(convId),
        avatarUrl: (cachedGroup && cachedGroup.avatarUrl) || '',
        online: false,
        unread: Number(conversation.unreadCount || 0),
        lastTime: formatListTime(conversation.updatedAt),
        lastSeq: Number(conversation.lastSeq || 0),
        serverPreview: lastMessagePreview(conversation.lastMessage),
        messages: messageCache.get(convId) || [],
        nextBeforeSeq: historyCursors.get(convId) || null,
        memberCount: Number((cachedGroup && cachedGroup.memberCount) || conversation.memberCount || 0),
        myRole: cachedGroup ? cachedGroup.myRole : null,
        groupId: cachedGroup ? String(cachedGroup.id) : '',
        joinMode: cachedGroup ? cachedGroup.joinMode || 'FREE' : 'FREE',
        muteAll: cachedGroup ? Boolean(cachedGroup.muteAll) : false,
        myMuteUntil: cachedGroup ? cachedGroup.myMuteUntil || null : null,
        group: cachedGroup || null,
        members: cachedGroup ? mapGroupMembers(cachedGroup.members) : []
      };
    }

    const peer = conversation.peer || {};
    const peerId = peer.id == null ? '' : String(peer.id);
    const name = peer.nickname || peer.username || conversation.name || '会话';
    return {
      id: 'srv_' + convId,
      serverId: convId,
      server: true,
      type: 'friend',
      name,
      username: peer.username || '',
      peerId,
      emoji: firstChar(name),
      color: colorFor(peerId || convId),
      online: false,
      unread: Number(conversation.unreadCount || 0),
      lastTime: formatListTime(conversation.updatedAt),
      lastSeq: Number(conversation.lastSeq || 0),
      serverPreview: lastMessagePreview(conversation.lastMessage),
      messages: messageCache.get(convId) || [],
      nextBeforeSeq: historyCursors.get(convId) || null,
      memberCount: 2
    };
  }

  function mergeMessages(existing, incoming) {
    const merged = [];
    for (const message of [...existing, ...incoming]) {
      const index = merged.findIndex((item) =>
        (message.serverMsgId && item.serverMsgId === message.serverMsgId) ||
        (message.clientMsgId && item.clientMsgId === message.clientMsgId));
      if (index >= 0) {
        const previous = merged[index];
        merged[index] = Object.assign({}, previous, message, {
          status: message.serverMsgId ? (previous.self ? '已发送' : previous.status) : previous.status
        });
      } else {
        merged.push(message);
      }
    }
    return merged.sort((a, b) => {
      const sa = a.seq == null ? Number.MAX_SAFE_INTEGER : Number(a.seq);
      const sb = b.seq == null ? Number.MAX_SAFE_INTEGER : Number(b.seq);
      return sa - sb;
    });
  }

  function rebuildChats() {
    const serverChats = server.conversations.map(conversationToChat);
    state.chats = serverChats;
    if (!state.chats.some((chat) => chat.id === state.activeChat)) {
      state.activeChat = serverChats.length ? serverChats[0].id : null;
    }
    applyPresenceToChats();
  }

  function applyMe(me) {
    const name = me.nickname || me.username;
    state.me = {
      id: String(me.id),
      username: me.username,
      name,
      emoji: local.meEmoji || firstChar(name),
      color: ME_COLOR,
      signature: me.signature || '',
      role: me.role || 'USER',
      presenceMode: me.presenceMode === 'BUSY' ? 'BUSY' : 'ONLINE'
    };
  }

  /* ---------------- 数据加载 ---------------- */
  async function refreshConversations() {
    try {
      const list = await window.HCApi.request('/conversations');
      server.conversations = list || [];
      rebuildChats();
    } catch (e) {
      handleLoadError(e);
      throw e;
    }
  }

  async function refreshContacts() {
    try {
      const [friends, requests, blacklist, groups] = await Promise.all([
        window.HCApi.request('/friends'),
        window.HCApi.request('/friends/requests'),
        window.HCApi.request('/blacklist'),
        window.HCApi.request('/groups')
      ]);
      server.friends = friends || [];
      server.requests = requests || [];
      server.blacklist = blacklist || [];
      server.groups = groups || [];
      state.contacts.friends = server.friends.map((friend) => {
        const name = friend.remark || friend.nickname || friend.username;
        return {
          id: String(friend.userId), name, username: friend.username,
          emoji: firstChar(name), color: colorFor(friend.userId),
          signature: friend.signature || '', remark: friend.remark || '',
          starred: Boolean(friend.starred),
          presence: friend.presence || 'OFFLINE',
          tags: friend.tags || [],
          avatarUrl: friend.avatarUrl || '',
          online: friend.presence === 'ONLINE' || friend.presence === 'BUSY',
          server: true
        };
      });
      applyPresenceToChats();
      state.contacts.requests = server.requests.map((request) => {
        const from = request.fromUser || {};
        const name = from.nickname || from.username || '用户';
        return {
          id: String(request.id), name, username: from.username || '',
          emoji: firstChar(name), color: colorFor(from.id),
          message: request.message || '', time: formatListTime(request.createdAt)
        };
      });
      state.contacts.groups = server.groups.map((group) => ({
        id: String(group.id),
        conversationId: String(group.conversationId),
        name: group.name,
        memberCount: Number(group.memberCount || 0),
        myRole: group.myRole,
        avatarUrl: group.avatarUrl || '',
        emoji: '👥',
        color: colorFor(group.conversationId)
      }));
      state.blacklist = server.blacklist.map((entry) => String(entry.userId));
      state.blacklistUsers = server.blacklist.map((entry) => {
        const name = entry.nickname || entry.username || '用户';
        return {
          id: String(entry.userId), name, username: entry.username || '',
          emoji: firstChar(name), color: colorFor(entry.userId)
        };
      });
    } catch (e) {
      handleLoadError(e);
      throw e;
    }
  }

  function applyPresenceToChats() {
    const byId = new Map(state.contacts.friends.map((friend) => [String(friend.id), friend]));
    for (const chat of state.chats) {
      if (chat.type !== 'friend' || !chat.peerId) continue;
      const friend = byId.get(String(chat.peerId));
      if (!friend) continue;
      chat.presence = friend.presence;
      chat.avatarUrl = friend.avatarUrl || '';
      chat.online = friend.presence === 'ONLINE' || friend.presence === 'BUSY';
      if (friend.remark || friend.name) chat.name = friend.remark || friend.name;
    }
  }

  let presenceTimer = null;
  function pingPresence() {
    if (!state.loggedIn) return Promise.resolve();
    return window.HCApi.request('/presence/ping', { method: 'POST' }).catch(() => {});
  }

  function startPresencePolling() {
    if (presenceTimer) clearInterval(presenceTimer);
    pingPresence();
    presenceTimer = setInterval(() => {
      if (!state.loggedIn || document.hidden) return;
      pingPresence().then(() => refreshContacts())
        .then(() => {
          renderListContent();
          if (view === 'contacts') render();
        })
        .catch(() => {});
    }, 45000);
  }

  function stopPresencePolling() {
    if (presenceTimer) clearInterval(presenceTimer);
    presenceTimer = null;
  }

  function handlePresence(frame) {
    const userId = String(frame.userId || '');
    const friend = state.contacts.friends.find((item) => String(item.id) === userId);
    if (!friend) return;
    friend.presence = frame.presence || 'OFFLINE';
    friend.online = friend.presence === 'ONLINE' || friend.presence === 'BUSY';
    applyPresenceToChats();
    renderListContent();
    if (view === 'contacts') render();
  }

  async function refreshWallet() {
    const data = await window.HCApi.request('/wallet');
    state.wallet = {
      balanceCents: Number(data.balanceCents || 0),
      loaded: true
    };
    if (view === 'settings') render();
    return state.wallet;
  }

  function walletText() {
    if (!state.wallet.loaded) return '—';
    return '¥' + (Number(state.wallet.balanceCents) / 100).toFixed(2);
  }

  async function rechargeWallet() {
    const input = prompt('演示充值金额（元）', '100');
    if (input === null) return;
    const amountYuan = Number(input);
    const amountCents = Math.round(amountYuan * 100);
    if (!(amountCents >= 1)) {
      showToast('请输入有效金额');
      return;
    }
    try {
      const wallet = await window.HCApi.request('/wallet/recharge', {
        method: 'POST',
        body: { amountCents, clientRequestId: uid('wr') }
      });
      state.wallet = { balanceCents: Number(wallet.balanceCents || 0), loaded: true };
      const target = $('#packetWalletBalance');
      if (target) target.textContent = walletText();
      if (view === 'settings') render();
      showToast('充值成功，余额 ' + walletText());
    } catch (e) {
      showToast(e.message || '充值失败');
    }
  }

  function applyGroupDetailToChat(chat, detail) {
    if (!chat || !detail) return;
    groupCache.set(chat.serverId, detail);
    chat.group = detail;
    chat.groupId = String(detail.id);
    chat.name = detail.name || chat.name;
    chat.memberCount = Number(detail.memberCount || 0);
    chat.myRole = detail.myRole;
    chat.notice = detail.notice || '';
    chat.ownerId = detail.ownerId == null ? '' : String(detail.ownerId);
    chat.joinMode = detail.joinMode || 'FREE';
    chat.muteAll = Boolean(detail.muteAll);
    chat.maxMembers = Number(detail.maxMembers || 100);
    chat.myMuteUntil = detail.myMuteUntil || null;
    chat.avatarUrl = detail.avatarUrl || '';
    chat.members = mapGroupMembers(detail.members);
  }

  async function loadGroupDetail(chat) {
    if (!chat || !chat.server || chat.type !== 'group') return;
    try {
      const detail = await window.HCApi.request('/groups/conversation/' + chat.serverId);
      applyGroupDetailToChat(chat, detail);
      if (isActiveChat(chat.id)) {
        refreshMessages();
        renderDetail();
        renderListContent();
        syncComposerMuteState(chat);
      }
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function loadMessages(chat, markRead) {
    if (!chat || !chat.server || loadingConversations.has(chat.serverId)) return;
    loadingConversations.add(chat.serverId);
    try {
      const cached = chat.messages || [];
      let lastSeq = cached.reduce((max, message) => Math.max(max, Number(message.seq) || 0), 0);
      let cursorMax = lastSeq;
      let incoming = [];

      if (lastSeq > 0) {
        let cursor = lastSeq;
        for (let page = 0; page < 5; page += 1) {
          const data = await window.HCApi.request(
            '/conversations/' + chat.serverId + '/sync?afterSeq=' + cursor + '&limit=200');
          const messages = (data.messages || []).map(mapServerMessage);
          incoming = incoming.concat(messages);
          if (Number(data.nextAfterSeq)) {
            cursorMax = Math.max(cursorMax, Number(data.nextAfterSeq));
          }
          if (!data.hasMore || !data.nextAfterSeq) break;
          cursor = Number(data.nextAfterSeq);
        }
      } else {
        const data = await window.HCApi.request(
          '/conversations/' + chat.serverId + '/messages?limit=50');
        incoming = (data.messages || []).map(mapServerMessage);
        chat.nextBeforeSeq = data.nextBeforeSeq == null ? null : String(data.nextBeforeSeq);
        if (chat.nextBeforeSeq) historyCursors.set(chat.serverId, chat.nextBeforeSeq);
        else historyCursors.delete(chat.serverId);
      }

      if (incoming.length) {
        chat.messages = filterDeletedMessages(chat, mergeMessages(cached, incoming));
        messageCache.set(chat.serverId, chat.messages);
        const last = chat.messages[chat.messages.length - 1];
        if (last) {
          chat.serverPreview = (last.self ? '我: ' : '') + last.text;
          chat.lastTime = last.time;
        }
      } else if (!messageCache.has(chat.serverId)) {
        messageCache.set(chat.serverId, cached);
      }

      chat.lastSeq = Math.max(
        chat.lastSeq || 0,
        cursorMax,
        chat.messages.reduce((max, message) => Math.max(max, Number(message.seq) || 0), 0));

      // 刷新后从服务端恢复“我是否已领取”，避免红包卡片重新显示为可领取
      await refreshRedPacketStatuses(chat);

      if (isActiveChat(chat.id)) {
        refreshMessages();
        if (markRead) markChatRead(chat);
      }
      updateBadges();
    } catch (e) {
      handleLoadError(e);
    } finally {
      loadingConversations.delete(chat.serverId);
    }
  }

  async function syncAll() {
    const chats = state.chats.filter((chat) => chat.server);
    for (const chat of chats) {
      await loadMessages(chat, isActiveChat(chat.id));
    }
    await refreshConversations();
    softRender();
  }

  async function refreshRedPacketStatuses(chat) {
    if (!chat || !chat.server || chat.packetStatusLoading) return;
    const packetIds = [...new Set((chat.messages || [])
      .filter((message) => message.type === 'redpacket' && message.packet && message.packet.packetId)
      .map((message) => String(message.packet.packetId)))];
    if (!packetIds.length) return;
    chat.packetStatusLoading = true;
    try {
      const statuses = await window.HCApi.request('/redpackets/claim-status', {
        method: 'POST', body: { packetIds }
      });
      const byId = new Map((statuses || []).map((status) => [String(status.packetId), status]));
      for (const message of chat.messages || []) {
        if (message.type !== 'redpacket' || !message.packet) continue;
        const status = byId.get(String(message.packet.packetId));
        if (!status) continue;
        if (status.claimed || !message.packet.claimed) {
          message.packet.claimed = Boolean(status.claimed);
          message.packet.claimedAmount = status.amountCents == null
            ? message.packet.claimedAmount
            : Number(status.amountCents);
        }
      }
      messageCache.set(chat.serverId, chat.messages);
    } catch (e) {
      // 状态恢复失败不阻塞聊天，下一次加载会重试
    } finally {
      chat.packetStatusLoading = false;
    }
  }

  async function markChatRead(chat) {
    if (!chat || !chat.server) return;
    const lastSeq = (chat.messages || []).reduce(
      (max, message) => Math.max(max, Number(message.seq) || 0), 0) || chat.lastSeq || 0;
    chat.unread = 0;
    if (!lastSeq) {
      updateBadges();
      return;
    }
    const sent = wsClient && wsClient.send({
      type: 'READ', conversationId: chat.serverId, seq: lastSeq
    });
    if (!sent) {
      try {
        await window.HCApi.request('/conversations/' + chat.serverId + '/read', {
          method: 'POST', body: { seq: lastSeq }
        });
      } catch (e) { /* ignore */ }
    }
    updateBadges();
  }

  function handleLoadError(error) {
    if (window.HCApi.isAuthError(error)) {
      onAuthLost();
      return;
    }
    if (error && error.message) showToast(error.message);
  }

  /* ---------------- WebSocket ---------------- */
  function connectWs() {
    if (wsClient) wsClient.close();
    wsClient = window.HCWs.create({
      onFrame: handleWsFrame,
      onStatus: (status) => {
        wsStatus = status;
        renderListPanel();
      },
      onOpen: () => {
        wsStatus = 'online';
        const recovered = wsEverConnected;
        wsEverConnected = true;
        if (recovered) showToast('实时连接已恢复');
        renderListPanel();
        syncAll().catch((e) => {
          if (window.HCApi.isAuthError(e)) onAuthLost();
        });
      },
      onAuthLost: onAuthLost
    });
    wsClient.connect();
  }

  function handleWsFrame(frame) {
    if (!frame || !frame.type) return;
    switch (frame.type) {
      case 'ACK':
        handleAck(frame);
        break;
      case 'PUSH':
        handlePush(frame);
        break;
      case 'DELIVERED':
        handleDelivered(frame);
        break;
      case 'READ':
        handleRemoteRead(frame);
        break;
      case 'RECALL':
        handleRecall(frame);
        break;
      case 'MESSAGE_DELETE':
        handleMessagesDeleted(frame);
        break;
      case 'CONVERSATION_DELETE':
        handleConversationDeleted(frame);
        break;
      case 'PRESENCE':
        handlePresence(frame);
        break;
      case 'ERROR':
        handleWsError(frame);
        break;
      case 'NOTIFY':
        notificationFeature.handle(frame);
        break;
      default:
        break;
    }
  }

  function handleAck(frame) {
    const chat = state.chats.find((item) => item.serverId === String(frame.conversationId));
    if (!chat) return;
    const message = (chat.messages || []).find((item) => item.clientMsgId === frame.clientMsgId);
    if (!message) return;
    message.serverMsgId = String(frame.serverMsgId);
    message.id = 'm_' + frame.serverMsgId;
    message.seq = Number(frame.seq);
    message.status = '已发送';
    message.createdAt = frame.createdAt || message.createdAt;
    message.time = formatTime(frame.createdAt) || message.time;
    if (frame.extra) {
      const extra = parseMessageExtra(frame.extra);
      message.quote = extra.quote || message.quote || null;
      message.mentions = extra.mentions || message.mentions || [];
      message.forwardedFrom = extra.forwardedFrom || message.forwardedFrom || null;
    }
    messageCache.set(chat.serverId, chat.messages);
    chat.lastSeq = Math.max(chat.lastSeq || 0, message.seq);
    if (isActiveChat(chat.id)) refreshMessages();
    renderListContent();
  }

  function handlePush(frame) {
    const convId = String(frame.conversationId);
    let chat = state.chats.find((item) => item.serverId === convId);
    if (!chat) {
      refreshConversations().then(() => {
        const found = state.chats.find((item) => item.serverId === convId);
        if (found) receivePush(found, frame);
        softRender();
      }).catch((e) => handleLoadError(e));
      return;
    }
    receivePush(chat, frame);
  }

  function receivePush(chat, frame) {
    const message = mapServerMessage({
      id: frame.serverMsgId,
      seq: frame.seq,
      senderId: frame.senderId,
      clientMsgId: frame.clientMsgId,
      type: frame.contentType,
      content: frame.content,
      extra: frame.extra,
      createdAt: frame.createdAt
    });
    if (isMessageDeleted(chat, message)) {
      chat.lastSeq = Math.max(chat.lastSeq || 0, message.seq);
      if (isActiveChat(chat.id)) markChatRead(chat);
      return;
    }
    const exists = chat.messages.some((item) =>
      item.serverMsgId === message.serverMsgId ||
      (message.clientMsgId && item.clientMsgId === message.clientMsgId));
    if (!exists) {
      chat.messages = mergeMessages(chat.messages, [message]);
      messageCache.set(chat.serverId, chat.messages);
    } else {
      const current = chat.messages.find((item) =>
        item.serverMsgId === message.serverMsgId ||
        (message.clientMsgId && item.clientMsgId === message.clientMsgId));
      if (current && frame.extra) {
        const extra = parseMessageExtra(frame.extra);
        current.quote = extra.quote || current.quote || null;
        current.mentions = extra.mentions || current.mentions || [];
        current.forwardedFrom = extra.forwardedFrom || current.forwardedFrom || null;
      }
    }
    chat.serverPreview = (message.self ? '我: ' : '') + message.text;
    chat.lastTime = message.time;
    chat.lastSeq = Math.max(chat.lastSeq || 0, message.seq);

    const active = isActiveChat(chat.id);
    if (active) {
      chat.unread = 0;
      refreshMessages();
      markChatRead(chat);
    } else if (!message.self) {
      chat.unread = (chat.unread || 0) + 1;
    }

    // 只对他人消息回送达回执；自己其他设备的 PUSH 不需要回执
    if (!message.self && wsClient) {
      wsClient.send({
        type: 'DELIVERED', conversationId: chat.serverId, serverMsgId: message.serverMsgId
      });
    }
    renderListContent();
    updateBadges();
  }

  function handleDelivered(frame) {
    const chat = state.chats.find((item) => item.serverId === String(frame.conversationId));
    if (!chat) return;
    const message = (chat.messages || []).find((item) => item.serverMsgId === String(frame.serverMsgId));
    if (!message) return;
    if (message.status !== '已读') message.status = '已送达';
    if (isActiveChat(chat.id)) refreshMessages();
  }

  function handleRemoteRead(frame) {
    const chat = state.chats.find((item) => item.serverId === String(frame.conversationId));
    if (!chat) return;
    const readSeq = Number(frame.seq) || 0;
    (chat.messages || []).forEach((message) => {
      if (message.self && Number(message.seq) <= readSeq) message.status = '已读';
    });
    if (isActiveChat(chat.id)) refreshMessages();
  }

  function handleRecall(frame) {
    const chat = state.chats.find((item) => item.serverId === String(frame.conversationId));
    if (!chat) return;
    const message = (chat.messages || []).find((item) =>
      String(item.serverMsgId) === String(frame.serverMsgId));
    if (!message) return;
    message.recalled = true;
    message.text = '';
    message.quote = null;
    message.mentions = [];
    if (Number(message.seq) >= Number(chat.lastSeq || 0)) {
      chat.serverPreview = '[消息已撤回]';
    }
    messageCache.set(chat.serverId, chat.messages);
    if (isActiveChat(chat.id)) refreshMessages();
    renderListContent();
  }

  function handleMessagesDeleted(frame) {
    const chat = state.chats.find((item) => item.serverId === String(frame.conversationId));
    if (!chat) return;
    const ids = new Set((frame.messageIds || []).map((id) => String(id)));
    for (const id of ids) markMessageDeleted(chat, { serverMsgId: id });
    chat.messages = (chat.messages || []).filter((message) => !ids.has(String(message.serverMsgId)));
    messageCache.set(chat.serverId, chat.messages);
    refreshLocalChatPreview(chat);
    if (isActiveChat(chat.id)) refreshMessages();
    renderListContent();
  }

  function removeChatLocally(chatId) {
    const chat = findChatById(chatId);
    if (!chat) return;
    if (chat.serverId) {
      messageCache.delete(chat.serverId);
      historyCursors.delete(chat.serverId);
    }
    state.chats = state.chats.filter((item) => item.id !== chat.id);
    if (state.activeChat === chat.id) {
      state.activeChat = state.chats.length ? state.chats[0].id : '';
    }
    detailOpen = false;
    mobileContentOpen = false;
  }

  function handleConversationDeleted(frame) {
    const chat = state.chats.find((item) => item.serverId === String(frame.conversationId));
    if (!chat) return;
    removeChatLocally(chat.id);
    resetMessageSelection();
    render();
    navigationFeature.discardOverlay();
  }

  function handleWsError(frame) {
    if (frame.clientMsgId) {
      const chat = state.chats.find((item) =>
        (item.messages || []).some((message) => message.clientMsgId === frame.clientMsgId));
      if (chat) {
        const message = chat.messages.find((item) => item.clientMsgId === frame.clientMsgId);
        if (message) {
          message.status = '发送失败';
          if (isActiveChat(chat.id)) refreshMessages();
        }
      }
    }
    showToast(frame.message || '消息发送失败');
  }

  function onAuthLost() {
    closeSession('登录已过期，请重新登录', false);
  }

  /* ---------------- 启动 / 登录 ---------------- */
  async function bootstrap() {
    const me = await window.HCApi.request('/users/me');
    server.me = me;
    applyMe(me);
    await Promise.all([refreshConversations(), refreshContacts()]);
    momentsFeature.resetFeed();
    state.wallet = { balanceCents: 0, loaded: false };
    state.loggedIn = true;
    mobileContentOpen = false;
    sessionFeature.start();
    // AI 历史按用户从后端加载，避免同一浏览器切换账号时看到上一个账号的对话
    local.aiMessages = defaultAiMessages();
    saveLocal();
    rebuildChats();
    render();
    navigationFeature.start();
    groupsFeature.handlePendingInvite().catch(() => {});
    refreshWallet().catch(() => {});
    connectWs();
    startPresencePolling();
    notificationFeature.refreshCount().catch(() => {});
    syncAll().catch((e) => {
      if (window.HCApi.isAuthError(e)) onAuthLost();
    });
  }

  async function restoreSession() {
    try {
      await bootstrap();
    } catch (e) {
      if (window.HCApi.isAuthError(e)) {
        window.HCApi.clear();
      } else {
        showToast('无法连接服务器：' + e.message);
      }
      render();
      if (!state.loggedIn) navigationFeature.stop();
    }
  }

  async function handleLoginSubmit() {
    const account = $('#loginAccount').value.trim();
    const password = $('#loginPassword').value.trim();
    const nickname = $('#loginNick').value.trim();
    if (!account || !password) {
      showToast('请输入账号和密码');
      return;
    }
    saveLoginDraft(account, password);
    const button = $('#loginBtn');
    button.disabled = true;
    const original = button.textContent;
    button.textContent = '请稍候…';
    try {
      if (loginMode === 'register') {
        await window.HCApi.register(account, password, nickname || account);
      } else {
        await window.HCApi.login(account, password);
      }
      await bootstrap();
      showToast('欢迎回来，' + state.me.name + '！');
    } catch (e) {
      showToast(e.message || '登录失败');
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  }

  function logout() {
    closeSession('已退出登录', true);
  }

  /* ---------------- 渲染：整体 ---------------- */
  function applyTheme() {
    document.documentElement.dataset.theme = state.theme;
  }

  function render() {
    if ($('#msgActionPop')) closeMessageActions();
    applyTheme();
    $('#loginScreen').classList.toggle('hidden', state.loggedIn);
    $('#app').classList.toggle('hidden', !state.loggedIn);
    if (!state.loggedIn) {
      const account = $('#loginAccount');
      const password = $('#loginPassword');
      if (account && !account.value && lastLoginAccount) account.value = lastLoginAccount;
      if (password && !password.value && lastLoginPassword) password.value = lastLoginPassword;
      return;
    }

    let cls = 'app';
    if (view === 'moments') cls += ' mode-moments';
    if (view === 'settings' || view === 'knowledge') cls += ' mode-settings';
    if (detailOpen && view === 'chats') cls += ' detail-open';
    if (mobileContentOpen && (view === 'chats' || view === 'contacts' || view === 'ai')) {
      cls += ' mobile-content-open';
    }
    $('#app').className = cls;

    renderRail();
    renderListPanel();
    renderMain();
    renderDetail();
    emojiFeature.restore();
  }

  function softRender() {
    if (!state.loggedIn) return;
    renderRail();
    renderListPanel();
    if (view === 'chats') refreshMessages();
    renderDetail();
    updateBadges();
  }

  function connectionLabel() {
    if (wsStatus === 'online') return '实时连接已建立';
    if (wsStatus === 'connecting') return '连接中…';
    return '离线 · 重连中';
  }

  function railActiveView() {
    if (view === 'knowledge' || view === 'ai') return 'ai';
    if (view === 'chats') {
      const chat = activeChat();
      return chat && chat.type === 'ai' ? 'ai' : 'chats';
    }
    return view;
  }

  function renderRail() {
    const active = railActiveView();
    $$('.rail-btn[data-view]').forEach((button) => {
      button.classList.toggle('active', button.dataset.view === active);
    });
    const avatar = $('#railAvatar');
    if (avatar) {
      avatar.textContent = state.me.emoji;
      avatar.classList.toggle('active', view === 'settings');
    }
    const themeButton = $('.rail-bottom [data-action="theme"]');
    if (themeButton) {
      themeButton.innerHTML = '<svg><use href="#' + (state.theme === 'dark' ? 'i-sun' : 'i-moon') + '"/></svg>';
    }
    updateBadges();
  }

  function updateBadges() {
    const chatUnread = state.chats
      .filter((chat) => chat.server)
      .reduce((sum, chat) => sum + (chat.unread || 0), 0);
    const requests = state.contacts.requests.length;

    const setDot = (id, count) => {
      const element = $('#' + id);
      if (!element) return;
      if (count > 0) {
        element.textContent = count > 99 ? '99+' : String(count);
        element.classList.remove('hidden');
      } else {
        element.classList.add('hidden');
      }
    };
    setDot('chatsDot', chatUnread);
    setDot('contactsDot', requests);
    setDot('aiDot', 0);
    setDot('notifyDot', notificationFeature.unread());

    document.title = chatUnread
      ? '(' + chatUnread + ') HelloChat · 智能即时通讯'
      : 'HelloChat · 智能即时通讯';
  }

  /* ---------------- 渲染：列表 ---------------- */
  function renderListPanel() {
    if (view === 'moments' || view === 'settings' || view === 'knowledge') return;
    if (view === 'ai') {
      aiFeature.renderListPanel();
      return;
    }
    const isContacts = view === 'contacts';
    $('#listTitle').textContent = isContacts ? '通讯录' : '消息';
    $('#listSub').textContent = isContacts
      ? state.contacts.friends.length + ' 位好友 · ' + state.contacts.requests.length + ' 条新申请 · ' + connectionLabel()
      : '保持连接，随时开聊 · ' + connectionLabel();
    const input = $('#listSearch');
    input.placeholder = isContacts ? '搜索联系人' : '搜索会话';
    input.value = listQuery;
    $('#listAction').innerHTML = isContacts
      ? '<svg><use href="#i-user-plus"/></svg><span>添加好友</span>'
      : '<svg><use href="#i-plus"/></svg><span>发起群聊</span>';
    $('#listAction').title = isContacts ? '添加好友' : '发起群聊';
    renderListContent();
  }

  function previewOf(chat) {
    if (chat.type === 'ai') {
      const messages = chat.messages || [];
      const last = messages[messages.length - 1];
      if (!last) return 'AI 助手';
      if (last.type === 'redpacket') return '[红包] ' + last.packet.blessing;
      if (last.type === 'image') return '[图片]';
      if (last.type === 'file') return '[文件] ' + last.fileName;
      return last.text;
    }
    return chat.serverPreview || '还没有消息，打个招呼吧';
  }

  function renderListContent() {
    const box = $('#listContent');
    if (!box) return;
    const query = listQuery.toLowerCase();

    if (view === 'ai') {
      aiFeature.renderConversationList();
      return;
    }

    if (view === 'chats') {
      const chats = state.chats.filter((chat) => {
        if (!query) return true;
        return chat.name.toLowerCase().includes(query) ||
          previewOf(chat).toLowerCase().includes(query);
      });
      if (!chats.length) {
        box.innerHTML = '<div class="empty"><div class="empty-icon">🔍</div>没有匹配的会话</div>';
        return;
      }
      box.innerHTML = chats.map((chat) => {
        const unread = chat.unread ? '<span class="unread">' + (chat.unread > 99 ? '99+' : chat.unread) + '</span>' : '';
        return '<div class="chat-item ' + (chat.id === state.activeChat ? 'active' : '') + '" data-action="open-chat" data-chat="' + chat.id + '">' +
          avatarHtml(chat, '', chat.type === 'ai') +
          '<div class="chat-main">' +
            '<div class="chat-row"><span class="chat-name">' + esc(chat.name) + '</span><span class="chat-time">' + esc(chat.lastTime || '') + '</span></div>' +
            '<div class="chat-row"><span class="chat-preview">' + esc(previewOf(chat)) + '</span>' + unread + '</div>' +
          '</div></div>';
      }).join('');
      return;
    }

    const requests = state.contacts.requests;
    const friends = state.contacts.friends.filter((friend) => {
      if (!query) return true;
      return friend.name.toLowerCase().includes(query) ||
        (friend.username || '').toLowerCase().includes(query) ||
        (friend.signature || '').toLowerCase().includes(query);
    });

    let html = '';
    html += '<div class="list-label">新的朋友</div>';
    html += '<div class="chat-item" data-action="open-requests">' +
      '<div class="avatar" style="background:linear-gradient(135deg,#5b8cff,#8b5cf6)">👋</div>' +
      '<div class="chat-main"><div class="chat-row"><span class="chat-name">新的朋友</span><span class="chat-time">' + (requests.length ? requests.length + ' 条' : '暂无') + '</span></div>' +
      '<div class="chat-row"><span class="chat-preview">好友申请与验证消息</span>' + (requests.length ? '<span class="unread">' + requests.length + '</span>' : '') + '</div></div></div>';

    html += '<div class="chat-item" data-action="create-group">' +
      '<div class="avatar" style="background:linear-gradient(135deg,#14b8a6,#0ea5e9)">👥</div>' +
      '<div class="chat-main"><div class="chat-row"><span class="chat-name">发起群聊</span></div>' +
      '<div class="chat-row"><span class="chat-preview">选择好友创建群聊</span></div></div></div>';

    const groups = state.contacts.groups.filter((group) =>
      !query || group.name.toLowerCase().includes(query));
    html += '<div class="list-label">群聊</div>';
    if (!groups.length) {
      html += '<div class="empty" style="padding:14px 12px;text-align:left;font-size:12px">暂无群聊，点击右上角 + 发起</div>';
    } else {
      html += groups.map((group) =>
        '<div class="chat-item" data-action="open-group" data-conversation="' + group.conversationId + '">' +
          avatarHtml({ emoji: '👥', color: group.color, avatarUrl: group.avatarUrl }) +
          '<div class="chat-main"><div class="chat-row"><span class="chat-name">' + esc(group.name) + '</span>' +
          '<span class="chat-time">' + group.memberCount + ' 人</span></div>' +
          '<div class="chat-row"><span class="chat-preview">' +
          (group.myRole === 'OWNER' ? '我创建的群聊' : '群聊') + '</span></div></div></div>').join('');
    }

    html += '<div class="list-label">好友</div>';
    if (!friends.length) {
      html += '<div class="empty" style="padding:14px 12px;text-align:left">' +
        (state.contacts.friends.length ? '没有匹配的好友' : '还没有好友，点击右上角添加') + '</div>';
    } else {
      html += friends.map((friend) => {
        const black = state.blacklist.includes(String(friend.id));
        return '<div class="chat-item ' + (friend.id === selectedContactId ? 'active' : '') + '" data-action="open-contact" data-friend="' + friend.id + '">' +
          avatarHtml(friend) +
          '<div class="chat-main"><div class="chat-row"><span class="chat-name">' +
            (friend.starred ? '★ ' : '') + esc(friend.name) +
            (black ? ' <span class="tag red" style="margin-left:4px">黑名单</span>' : '') + '</span></div>' +
          '<div class="chat-row"><span class="chat-preview">' +
            esc(presenceLabel(friend.presence) + ' · ' + (friend.signature || '@' + friend.username)) +
          '</span></div></div></div>';
      }).join('');
    }
    box.innerHTML = html;
  }

  /* ---------------- 渲染：主区域 ---------------- */
  function renderMain() {
    const main = $('#mainPanel');
    if (view === 'chats') {
      main.innerHTML = chatViewHtml();
      const box = $('#messages');
      if (box) box.scrollTop = box.scrollHeight;
      if (messageSelection.active) syncMessageSelectionUi();
    } else if (view === 'contacts') {
      main.innerHTML = contactsFeature.viewHtml();
    } else if (view === 'moments') {
      main.innerHTML = momentsFeature.viewHtml();
      momentsFeature.restoreDraft();
    } else if (view === 'settings') {
      main.innerHTML = settingsFeature.viewHtml();
    } else if (view === 'knowledge') {
      main.innerHTML = knowledgeFeature.viewHtml();
    } else if (view === 'ai') {
      main.innerHTML = aiFeature.viewHtml();
      const box = $('#aiMessages');
      if (box) box.scrollTop = box.scrollHeight;
    }
  }

  function activeChat() {
    return state.chats.find((chat) => chat.id === state.activeChat) || state.chats[0];
  }

  function isActiveChat(id) {
    return view === 'chats' && state.activeChat === id;
  }

  function subtitleOf(chat) {
    if (!chat) return '';
    if (chat.type === 'ai') return 'AI 助手 · MCP / 知识库 / Skills 演示';
    if (chat.type === 'group') {
      return (chat.memberCount || (chat.members ? chat.members.length : 0)) +
        ' / ' + Number(chat.maxMembers || 100) + ' 位成员';
    }
    const status = presenceLabel(chat.presence);
    return status + ' · ' + (chat.username ? '@' + chat.username : 'HelloChat 用户');
  }

  function composerQuoteHtml(chat) {
    const quote = chat.quoteTarget;
    if (!quote) return '';
    return '<div class="composer-quote">' +
      '<div class="composer-quote-body"><span>引用 ' + esc(quote.senderName || '消息') + '</span>' +
      '<div>' + esc(quote.preview || '') + '</div></div>' +
      '<button type="button" class="composer-quote-cancel" data-action="cancel-quote">×</button></div>';
  }

  function groupMuteState(chat) {
    if (!chat || chat.type !== 'group') return { muted: false, text: '' };
    const role = chat.myRole || 'MEMBER';
    if (role === 'OWNER' || role === 'ADMIN') return { muted: false, text: '' };
    if (chat.muteAll) return { muted: true, text: '全员禁言中，暂不能发言' };
    if (chat.myMuteUntil && Date.parse(chat.myMuteUntil) > Date.now()) {
      return { muted: true, text: '你已被禁言至 ' + formatListTime(chat.myMuteUntil) };
    }
    return { muted: false, text: '' };
  }

  function syncComposerMuteState(chat) {
    if (!chat || !isActiveChat(chat.id)) return;
    const mute = groupMuteState(chat);
    const input = $('#msgInput');
    if (input) {
      input.disabled = mute.muted;
      input.placeholder = mute.muted ? '当前不能发言' : '发消息给 ' + chat.name + '…';
    }
    const send = $('.composer-box .send-btn');
    if (send) send.disabled = mute.muted;
    const box = $('.composer-box');
    if (box) box.classList.toggle('muted', mute.muted);
    const hint = $('.composer-hint');
    if (hint) hint.textContent = mute.muted ? mute.text : 'Enter 发送 · Shift+Enter 换行';
  }

  function chatViewHtml() {
    const chat = activeChat();
    if (!chat) {
      return '<div class="empty"><div class="empty-icon">💬</div>暂无会话</div>';
    }
    const mute = groupMuteState(chat);
    const selecting = messageSelection.active && messageSelection.chatId === chat.id;
    const selectedCount = selecting ? messageSelection.keys.size : 0;
    const mentionTool = chat.type === 'group'
      ? '<button class="tool-btn mention-tool" data-action="open-mention" title="提醒群成员">@</button>'
      : '';
    return '<div class="chat-view' + (selecting ? ' selecting' : '') + '">' +
      '<header class="chat-head">' +
        '<div class="chat-head-left">' +
          '<button class="icon-btn mobile-back" data-action="mobile-back" aria-label="返回">‹</button>' +
          '<div class="who" data-action="toggle-detail">' +
            avatarHtml(chat, 'sm', chat.type === 'ai') +
            '<div class="who-text"><div class="who-name">' + esc(chat.name) + '</div>' +
            '<div class="who-sub">' + esc(subtitleOf(chat)) + '</div></div>' +
          '</div>' +
        '</div>' +
        '<div class="chat-actions">' +
          (chat.type === 'ai'
            ? '<button class="icon-btn" data-action="open-ai-settings" title="AI 设置"><svg><use href="#i-more"/></svg></button>'
            : '<button class="icon-btn" data-action="call" data-mode="voice" title="语音通话（演示）"><svg><use href="#i-phone"/></svg></button>' +
              '<button class="icon-btn" data-action="call" data-mode="video" title="视频通话（演示）"><svg><use href="#i-video"/></svg></button>' +
              '<button class="icon-btn" data-action="toggle-detail" title="聊天信息"><svg><use href="#i-more"/></svg></button>') +
        '</div>' +
      '</header>' +
      '<div class="messages' + (selecting ? ' selecting' : '') + '" id="messages">' + messagesHtml(chat) + '</div>' +
      '<div class="msg-select-bar">' +
        '<button type="button" class="btn-soft" data-action="select-cancel">取消</button>' +
        '<span class="msg-select-count" id="msgSelectCount">已选择 ' + selectedCount + ' 条</span>' +
        '<button type="button" class="btn-soft" data-action="select-copy"' +
          (selectedCount ? '' : ' disabled') + '>复制</button>' +
        '<button type="button" class="btn-soft" data-action="select-forward"' +
          (selectedCount ? '' : ' disabled') + '>转发</button>' +
        '<button type="button" class="btn-soft danger" data-action="select-delete"' +
          (selectedCount ? '' : ' disabled') + '>删除</button>' +
      '</div>' +
      '<div class="composer">' +
        (chat.type === 'ai' ? aiFeature.scopeRowHtml() : '') +
        '<div class="composer-tools">' +
          '<button class="tool-btn" data-action="tool-emoji" title="表情">🙂</button>' +
          '<button class="tool-btn" data-action="send-image" title="发送图片"><svg><use href="#i-image"/></svg></button>' +
          '<button class="tool-btn" data-action="send-file" title="发送文件"><svg><use href="#i-file"/></svg></button>' +
          '<button class="tool-btn" data-action="open-redpacket" title="发红包" style="font-size:19px">🧧</button>' +
          mentionTool +
          '<span class="composer-hint">' + (mute.muted ? esc(mute.text) : 'Enter 发送 · Shift+Enter 换行') + '</span>' +
        '</div>' +
        composerQuoteHtml(chat) +
        '<div class="composer-box' + (mute.muted ? ' muted' : '') + '">' +
          '<textarea id="msgInput" rows="1" placeholder="' +
            (mute.muted ? '当前不能发言' : '发消息给 ' + esc(chat.name) + '…') + '"' +
            (mute.muted ? ' disabled' : '') + '></textarea>' +
          '<button class="send-btn" data-action="send" title="发送"' +
            (mute.muted ? ' disabled' : '') + '><svg><use href="#i-send"/></svg></button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function messagesHtml(chat) {
    const list = [...filterDeletedMessages(chat, chat.messages || [])].sort((a, b) => {
      const sa = a.seq == null ? Number.MAX_SAFE_INTEGER : Number(a.seq);
      const sb = b.seq == null ? Number.MAX_SAFE_INTEGER : Number(b.seq);
      return sa - sb;
    });
    const older = chat.server && chat.nextBeforeSeq
      ? '<div class="load-older-messages"><button type="button" class="btn-soft" ' +
        'data-action="load-older-messages"' + (chat.loadingOlder ? ' disabled' : '') + '>' +
        (chat.loadingOlder ? '加载中…' : '加载更早消息') + '</button></div>'
      : '';
    return older + list.map((message) => messageHtml(chat, message)).join('');
  }

  function senderEntity(chat, message) {
    if (message.self) return state.me;
    if (chat.type === 'group') {
      const member = (chat.members || []).find((item) =>
        String(item.id) === String(message.senderId));
      if (member) return member;
      return { name: '群成员', emoji: '?', color: colorFor(message.senderId) };
    }
    return chat;
  }

  function messageHtml(chat, message) {
    if (message.type === 'system') {
      return '<div class="sys-msg">' + esc(message.text) + '</div>';
    }
    const sender = senderEntity(chat, message);
    const showSender = chat.type === 'group' && !message.self;
    const key = messageKey(message);
    const selected = messageSelection.active
      && messageSelection.chatId === chat.id && messageSelection.keys.has(key);
    const actions = message.serverMsgId
      ? '<button type="button" class="msg-more" data-action="message-actions" ' +
        'data-chat="' + chat.id + '" data-msg="' + esc(message.serverMsgId) + '" title="消息操作">⋯</button>'
      : '';
    const avatar = message.self
      ? '<div class="msg-avatar-wrap"><span class="msg-self-name">' + esc(sender.name) + '</span>' +
        avatarHtml(sender) + '</div>'
      : avatarHtml(sender);
    return '<div class="msg-row ' + (message.self ? 'self' : '') + (selected ? ' selected' : '') + '"' +
      ' data-chat="' + chat.id + '" data-msg-key="' + esc(key) + '"' +
      (message.serverMsgId ? ' id="m_' + esc(message.serverMsgId) + '"' : '') + '>' +
      avatar +
      '<div class="bubble-wrap">' +
        (showSender ? '<span class="sender">' + esc(sender.name) + '</span>' : '') +
        bubbleHtml(chat, message) +
        '<span class="meta">' + esc(message.time || '') +
        (message.self && message.status ? ' · ' + esc(message.status) : '') + actions + '</span>' +
      '</div>' +
    '</div>';
  }

  function quoteSenderName(chat, quote) {
    if (!quote) return '消息';
    if (String(quote.senderId) === String(state.me.id)) return '我';
    if (chat.type === 'group') {
      const member = (chat.members || []).find((item) => String(item.id) === String(quote.senderId));
      if (member) return member.name;
    }
    return chat.name || '消息';
  }

  function quoteHtml(chat, message) {
    const quote = message.quote;
    if (!quote) return '';
    return '<div class="quote-block" data-action="jump-quote" data-msg="' +
      esc(quote.messageId || '') + '">' +
      '<span class="quote-name">' + esc(quoteSenderName(chat, quote)) + '</span>' +
      '<span class="quote-snippet">' + esc(quote.snippet || '') + '</span></div>';
  }

  function forwardedHtml(message) {
    if (!message.forwardedFrom) return '';
    return '<div class="forward-tag">转发消息</div>';
  }

  function mentionTextHtml(chat, text, mentions) {
    let html = esc(text || '');
    if (!mentions || !mentions.length) return html.replace(/\n/g, '<br>');
    const names = (chat.members || [])
      .filter((member) => mentions.some((id) => String(id) === String(member.id)))
      .map((member) => member.name)
      .sort((a, b) => b.length - a.length);
    for (const name of names) {
      html = html.split('@' + esc(name)).join(
        '<span class="mention">@' + esc(name) + '</span>');
    }
    return html.replace(/\n/g, '<br>');
  }

  function bubbleHtml(chat, message) {
    if (message.recalled) {
      return '<div class="bubble recalled">消息已撤回</div>';
    }
    if (message.type === 'text') {
      if (message.thinking) {
        return '<div class="bubble ai-thinking">正在思考' +
          '<span class="typing"><span></span><span></span><span></span></span></div>';
      }
      return '<div class="bubble">' + quoteHtml(chat, message) + forwardedHtml(message) +
        mentionTextHtml(chat, message.text, message.mentions) +
        citationHtml(message.citations) + '</div>';
    }
    if (message.type === 'image') {
      if (message.imageUrl) {
        return '<div class="bubble bare"><div class="img-link" role="button" tabindex="0"' +
          ' data-action="preview-image" data-url="' + esc(message.imageUrl) +
          '" title="查看大图"><div class="img-card">' +
          '<img src="' + esc(message.imageUrl) + '" alt="' + esc(message.label || '图片') + '" draggable="false">' +
          '<span class="img-label">' + esc(message.label || '图片') + '</span></div></div></div>';
      }
      return '<div class="bubble bare"><div class="img-card" style="background:' + (message.grad || IMG_GRADS[0]) + '">' +
        '<span>' + esc(message.emoji || '🖼️') + '</span><span class="img-label">' + esc(message.label || '图片') + '</span></div></div>';
    }
    if (message.type === 'file') {
      const card = '<div class="file-card"><div class="file-ic"><svg><use href="#i-file"/></svg></div>' +
        '<div><div class="file-name">' + esc(message.fileName || '文件') + '</div>' +
        '<div class="file-size">' + esc(message.fileSize || '') + '</div></div></div>';
      return '<div class="bubble bare">' + (message.fileUrl
        ? '<a class="file-link" href="' + esc(message.fileUrl) + '" target="_blank" rel="noopener">' + card + '</a>'
        : card) + '</div>';
    }
    if (message.type === 'redpacket') {
      const packet = message.packet || {};
      const serverPacket = packet.packetId != null;
      let stateText;
      if (message.self && serverPacket) {
        stateText = '查看详情';
      } else if (message.self) {
        stateText = '已领取 ' + (packet.claimedCount || 0) + '/' + packet.count;
      } else if (packet.claimed) {
        stateText = '已领取 ¥' + (Number(packet.claimedAmount || 0) / 100).toFixed(2);
      } else {
        stateText = '点击领取';
      }
      const packetType = (packet.type || '').toUpperCase() === 'NORMAL' ? '普通红包' : '拼手气红包';
      return '<div class="bubble bare"><div class="packet-card" data-action="claim-packet" data-chat="' + chat.id + '" data-msg="' + message.id + '">' +
        '<div class="packet-icon">🧧</div>' +
        '<div><div class="packet-title">' + esc(packet.blessing || '恭喜发财，大吉大利') + '</div>' +
        '<div class="packet-sub">' + packetType + ' · ' + (packet.count || 0) + ' 个</div></div>' +
        '<div class="packet-state">' + stateText + '</div>' +
      '</div></div>';
    }
    return '<div class="bubble">' + esc(message.text || '') + '</div>';
  }

  function presenceLabel(presence) {
    if (presence === 'ONLINE') return '在线';
    if (presence === 'BUSY') return '忙碌';
    return '离线';
  }

  /* ---------------- 渲染：右侧详情 ---------------- */
  function renderDetail() {
    const panel = $('#detailPanel');
    if (!detailOpen || view !== 'chats') {
      panel.classList.add('hidden');
      return;
    }
    const chat = activeChat();
    panel.classList.remove('hidden');
    if (!chat) {
      panel.innerHTML = '';
      return;
    }

    const closeButton = '<button class="icon-btn" data-action="close-detail"><svg><use href="#i-close"/></svg></button>';

    if (chat.type === 'ai') {
      panel.innerHTML =
        '<div class="detail-head"><span>AI 助手</span>' + closeButton + '</div>' +
        '<div class="detail-profile">' + avatarHtml(chat, 'lg') +
          '<div class="detail-name">HelloChat AI</div><div class="detail-id">Spring AI · LangChain4j RAG · 本地 MCP</div>' +
          '<span class="tag">● 在线</span></div>' +
        '<div class="detail-card"><h4>能力矩阵</h4><div class="cap-list">' +
          '<div class="cap-item"><span class="cap-dot"></span>MCP 工具调用</div>' +
          '<div class="cap-item"><span class="cap-dot"></span>知识库 RAG</div>' +
          '<div class="cap-item"><span class="cap-dot"></span>Skills（消息总结 / 代码评审 / 会议纪要）</div>' +
          '<div class="cap-item"><span class="cap-dot"></span>会话记忆</div>' +
        '</div></div>' +
        '<div class="detail-card"><h4>说明</h4><p>真实 DeepSeek 模型、SSE 流式输出、pgvector 知识库引用和本地 MCP 工具已接入。</p></div>';
      return;
    }

    if (chat.type === 'group') {
      const members = chat.members || [];
      const myRole = chat.myRole || 'MEMBER';
      const canManage = myRole === 'OWNER' || myRole === 'ADMIN';
      const muteAll = Boolean(chat.muteAll);
      const joinMode = chat.joinMode || 'FREE';
      const memberRows = members.map((member) => {
        const isSelf = String(member.id) === String(state.me.id);
        const memberMuted = member.muteUntil && Date.parse(member.muteUntil) > Date.now();
        let actions = '';
        if (canManage && !isSelf && member.role !== 'OWNER') {
          if (myRole === 'OWNER') {
            actions += '<button class="btn-soft" data-action="group-set-role" data-user-id="' + member.id +
              '" data-role="' + (member.role === 'ADMIN' ? 'MEMBER' : 'ADMIN') + '">' +
              (member.role === 'ADMIN' ? '取消管理员' : '设为管理员') + '</button>';
            actions += '<button class="btn-soft" data-action="group-transfer-owner" data-user-id="' +
              member.id + '">转让群主</button>';
          }
          if (member.role === 'MEMBER') {
            actions += memberMuted
              ? '<button class="btn-soft" data-action="group-unmute-member" data-user-id="' + member.id + '">解除禁言</button>'
              : '<button class="btn-soft" data-action="group-mute-member" data-user-id="' + member.id + '">禁言</button>';
          }
          actions += '<button class="btn-soft danger" data-action="group-kick" data-user-id="' + member.id + '">移除</button>';
        }
        return '<div class="blacklist-row"><div class="blacklist-left">' + avatarHtml(member, 'sm') +
          '<span>' + esc(member.name) + '</span>' +
          '<span class="tag ' + (member.role === 'OWNER' ? '' : 'gray') + '">' + groupRoleName(member.role) + '</span>' +
          (memberMuted ? '<span class="tag red">已禁言</span>' : '') +
          (isSelf ? '<span class="tag">我</span>' : '') + '</div>' +
          '<div class="member-actions">' + actions + '</div></div>';
      }).join('');

      panel.innerHTML =
        '<div class="detail-head"><span>群聊信息</span>' + closeButton + '</div>' +
        '<div class="detail-profile">' + avatarHtml({ emoji: '👥', color: chat.color, avatarUrl: chat.avatarUrl }, 'lg') +
          '<div class="detail-name">' + esc(chat.name) + '</div>' +
          '<div class="detail-id">' + (chat.memberCount || members.length) + ' / ' +
            Number(chat.maxMembers || 100) + ' 位成员</div>' +
          '<span class="tag">' + groupRoleName(myRole) + '</span>' +
          (muteAll ? '<span class="tag red">全员禁言</span>' : '') + '</div>' +
        '<div class="detail-card"><h4>群公告</h4><p>' + esc(chat.notice || '暂无群公告') + '</p></div>' +
        (canManage ? '<div class="detail-actions"><div class="row">' +
          '<button class="btn-soft" data-action="group-edit-notice">编辑群公告</button>' +
          '<button class="btn-soft" data-action="group-edit-avatar">修改群头像</button>' +
          (myRole === 'OWNER' ? '<button class="btn-soft" data-action="group-edit-max">成员上限</button>' : '') +
        '</div></div>' : '') +
        '<div class="detail-card"><h4>群设置</h4>' +
          '<div class="setting-row"><div><div class="setting-label">入群审批</div>' +
            '<div class="setting-sub">' + (joinMode === 'APPROVAL' ? '申请后需管理员通过' : '通过邀请链接可直接加入') + '</div></div>' +
            (canManage ? '<button class="btn-soft" data-action="group-toggle-join-mode">' +
              (joinMode === 'APPROVAL' ? '关闭审批' : '开启审批') + '</button>' : '<span class="tag">' +
              (joinMode === 'APPROVAL' ? '需审批' : '自由加入') + '</span>') + '</div>' +
          '<div class="setting-row"><div><div class="setting-label">全员禁言</div>' +
            '<div class="setting-sub">群主和管理员不受影响</div></div>' +
            (canManage ? '<button class="btn-soft' + (muteAll ? ' danger' : '') + '" data-action="group-toggle-mute-all">' +
              (muteAll ? '关闭禁言' : '开启禁言') + '</button>' : '<span class="tag ' + (muteAll ? 'red' : '') + '">' +
              (muteAll ? '已开启' : '未开启') + '</span>') + '</div>' +
        '</div>' +
        (canManage
          ? '<div class="detail-actions"><div class="row">' +
              '<button class="btn-soft" data-action="group-invite">邀请链接 / 二维码</button>' +
              '<button class="btn-soft" data-action="group-join-requests">入群申请</button></div></div>'
          : '') +
        '<div class="detail-card"><h4>群成员</h4>' +
          (memberRows || '<div class="empty" style="padding:14px">加载中…</div>') + '</div>' +
        (canManage ? '<button class="btn-soft" data-action="group-add-members">邀请成员</button>' : '') +
        '<div class="detail-actions"><div class="row">' +
          '<button class="btn-soft danger" data-action="delete-conversation">删除会话</button>' +
          '<button class="btn-soft danger" data-action="group-leave">' +
          (myRole === 'OWNER' ? '请先转让群主' : '退出群聊') + '</button>' +
          (myRole === 'OWNER' ? '<button class="btn-soft danger" data-action="group-dissolve">解散群聊</button>' : '') +
        '</div></div>';
      return;
    }

    const friend = chat.peerId
      ? state.contacts.friends.find((item) => String(item.id) === String(chat.peerId))
      : null;
    if (!friend) {
      panel.innerHTML = '<div class="detail-head"><span>聊天信息</span>' + closeButton + '</div>' +
        '<div class="detail-profile">' + avatarHtml(chat, 'lg') +
        '<div class="detail-name">' + esc(chat.name) + '</div>' +
        '<div class="detail-id">' + (chat.username ? '@' + esc(chat.username) : '') + '</div></div>';
      return;
    }

    const black = state.blacklist.includes(String(friend.id));
    panel.innerHTML =
      '<div class="detail-head"><span>聊天信息</span>' + closeButton + '</div>' +
      '<div class="detail-profile">' + avatarHtml(friend, 'lg') +
        '<div class="detail-name">' + esc(friend.name) + '</div>' +
        '<div class="detail-id">HelloChat ID: ' + esc(friend.id) + '</div>' +
        '<div class="detail-sig">' + esc(friend.signature || '这个人很懒，什么都没写') + '</div>' +
        (black ? '<span class="tag red">已加入黑名单</span>' : '') + '</div>' +
      '<div class="detail-card"><h4>资料</h4><p>用户名：@' + esc(friend.username || '-') +
        (friend.remark ? '<br>备注：' + esc(friend.remark) : '') + '</p></div>' +
      '<div class="detail-actions">' +
        '<div class="row"><button class="btn-soft" data-action="set-remark" data-friend="' + friend.id + '">设置备注</button>' +
        '<button class="btn-soft danger" data-action="blacklist-contact" data-friend="' + friend.id + '">' + (black ? '移出黑名单' : '加入黑名单') + '</button></div>' +
        '<div class="row"><button class="btn-soft danger" data-action="delete-conversation">删除会话</button>' +
        '<button class="btn-soft danger" data-action="delete-friend" data-friend="' + friend.id + '">删除好友</button></div>' +
      '</div>';
  }

  /* ---------------- 消息操作 ---------------- */
  function refreshMessages() {
    if ($('#msgActionPop')) closeMessageActions();
    const chat = activeChat();
    const box = $('#messages');
    if (!chat || !box) return;
    box.innerHTML = messagesHtml(chat);
    box.scrollTop = box.scrollHeight;
  }

  function refreshMessagesPreservePosition() {
    if ($('#msgActionPop')) closeMessageActions();
    const chat = activeChat();
    const box = $('#messages');
    if (!chat || !box) return;
    const previousHeight = box.scrollHeight;
    const previousTop = box.scrollTop;
    box.innerHTML = messagesHtml(chat);
    box.scrollTop = Math.max(0, previousTop + box.scrollHeight - previousHeight);
    if (messageSelection.active) syncMessageSelectionUi();
  }

  async function loadOlderMessages() {
    const chat = activeChat();
    if (!chat || !chat.server || !chat.nextBeforeSeq || chat.loadingOlder) return;
    chat.loadingOlder = true;
    refreshMessagesPreservePosition();
    try {
      const data = await window.HCApi.request(
        '/conversations/' + chat.serverId + '/messages?beforeSeq=' +
        encodeURIComponent(chat.nextBeforeSeq) + '&limit=50');
      const older = (data.messages || []).map(mapServerMessage);
      if (older.length) {
        chat.messages = filterDeletedMessages(chat, mergeMessages(chat.messages || [], older));
        messageCache.set(chat.serverId, chat.messages);
      }
      chat.nextBeforeSeq = data.nextBeforeSeq == null ? null : String(data.nextBeforeSeq);
      if (chat.nextBeforeSeq) historyCursors.set(chat.serverId, chat.nextBeforeSeq);
      else historyCursors.delete(chat.serverId);
      chat.loadingOlder = false;
      refreshMessagesPreservePosition();
    } catch (e) {
      chat.loadingOlder = false;
      refreshMessagesPreservePosition();
      handleLoadError(e);
    }
  }

  function findChatById(chatId) {
    return state.chats.find((item) => item.id === chatId) || null;
  }

  function findServerMessage(chat, messageId) {
    return (chat.messages || []).find((item) =>
      String(item.serverMsgId) === String(messageId)) || null;
  }

  function messagePreviewText(message) {
    if (!message) return '';
    if (message.type === 'text') return message.text || '';
    if (message.type === 'image') return '[图片]';
    if (message.type === 'file') return '[文件] ' + (message.fileName || '');
    if (message.type === 'redpacket') return '[红包] ' + ((message.packet && message.packet.blessing) || '');
    return '[' + (message.type || '消息') + ']';
  }

  function findMessageByKey(chat, key) {
    return (chat.messages || []).find((item) => messageKey(item) === String(key)) || null;
  }

  function canRecall(message) {
    if (!message || !message.self || message.recalled || !message.serverMsgId
        || !message.createdAt) return false;
    if (message.type === 'redpacket') return false;
    const created = parseServerTime(message.createdAt);
    return created != null && Date.now() - created.getTime() <= 120000;
  }

  function isRecallExpired(message) {
    if (!message || !message.self || message.recalled || !message.createdAt) return false;
    if (message.type === 'redpacket') return false;
    const created = parseServerTime(message.createdAt);
    return created != null && Date.now() - created.getTime() > 120000;
  }

  function messageCopyText(message) {
    if (!message || message.recalled) return '';
    if (message.type === 'text') return message.text || '';
    return '';
  }

  async function copyTextToClipboard(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* use fallback */ }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.left = '-9999px';
      area.style.top = '0';
      document.body.appendChild(area);
      area.select();
      area.setSelectionRange(0, area.value.length);
      const copied = document.execCommand('copy');
      area.remove();
      return copied;
    } catch (e) {
      return false;
    }
  }

  function messageActionButton(action, icon, label, chat, key, extraClass, disabled) {
    return '<button type="button" class="msg-action-item' + (extraClass ? ' ' + extraClass : '') +
      '" data-action="' + action + '" data-chat="' + chat.id +
      '" data-msg="' + esc(key) + '"' + (disabled ? ' disabled' : '') + '>' +
      '<span class="msg-action-icon">' + icon + '</span><span>' + label + '</span></button>';
  }

  function openMessageActions(chatId, messageId, rowElement) {
    const chat = findChatById(chatId);
    const message = chat && findMessageByKey(chat, messageId);
    if (!chat || !message) return;
    const key = messageKey(message);
    const ownServerMessage = message.self && message.serverMsgId
      && !message.recalled && message.type !== 'redpacket';
    const actions = [];
    if (canRecall(message)) {
      actions.push(messageActionButton('recall-message', '↩️', '撤回', chat, key, 'danger'));
    } else if (ownServerMessage) {
      actions.push(messageActionButton('recall-message', '↩️', '撤回', chat, key, 'danger', true));
    }
    if (chat.server && message.serverMsgId && !message.recalled) {
      actions.push(messageActionButton('quote-message', '💬', '引用', chat, key));
      if (message.type !== 'redpacket') {
        actions.push(messageActionButton('forward-message', '↗️', '转发', chat, key));
      }
    }
    if (messageCopyText(message)) {
      actions.push(messageActionButton('copy-message', '📋', '复制', chat, key));
    }
    if (chat.server && message.serverMsgId && !message.recalled
        && message.type !== 'redpacket') {
      actions.push(messageActionButton('favorite-message', '⭐', '收藏', chat, key));
    }
    actions.push(messageActionButton('delete-message', '🗑️', '删除', chat, key, 'danger'));
    actions.push(messageActionButton('message-multi-select', '☑️', '多选', chat, key));
    const row = rowElement || $$('#messages .msg-row[data-msg-key]').find((item) =>
      item.dataset.chat === chat.id && item.dataset.msgKey === key);
    closeModal();
    showMessageActionPopup(row, actions.join(''));
  }

  function closeMessageActions() {
    const pop = $('#msgActionPop');
    if (!pop) return;
    pop.remove();
  }

  function showMessageActionPopup(row, actionsHtml) {
    closeMessageActions();
    if (!row || !row.isConnected) return;
    const pop = document.createElement('div');
    pop.id = 'msgActionPop';
    pop.className = 'msg-action-pop';
    pop.setAttribute('role', 'menu');
    pop.setAttribute('aria-label', '消息操作');
    pop.innerHTML = '<div class="msg-action-pop-inner">' + actionsHtml + '</div>';
    document.body.appendChild(pop);

    const anchor = row.querySelector('.bubble-wrap') || row.querySelector('.bubble') || row;
    const rect = anchor.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const margin = 10;
    let left = rect.left + rect.width / 2 - popRect.width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - popRect.width - margin));
    let top = rect.top - popRect.height - 12;
    let below = false;
    if (top < margin) {
      top = Math.max(margin, Math.min(
        rect.bottom + 12,
        window.innerHeight - popRect.height - margin
      ));
      below = true;
    }
    const arrowX = Math.max(18, Math.min(
      rect.left + rect.width / 2 - left,
      popRect.width - 18
    ));
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
    pop.style.setProperty('--arrow-x', Math.round(arrowX) + 'px');
    pop.classList.toggle('below', below);
  }

  function handleMessageActionPointerDown(event) {
    const pop = $('#msgActionPop');
    if (!pop) return;
    if (pop.contains(event.target)) return;
    closeMessageActions();
  }

  function handleMessageActionViewportChange(event) {
    const pop = $('#msgActionPop');
    if (!pop) return;
    if (event && event.type === 'scroll' && event.target
        && event.target.nodeType && pop.contains(event.target)) return;
    closeMessageActions();
  }

  function captureMessageAnchor(key) {
    const box = $('#messages');
    if (!box) return null;
    const wanted = key == null ? null : String(key);
    const row = wanted
      ? $$('.msg-row[data-msg-key]', box).find((item) => item.dataset.msgKey === wanted)
      : null;
    return {
      box,
      scrollTop: box.scrollTop,
      rowTop: row ? row.getBoundingClientRect().top : null,
      key: wanted
    };
  }

  function restoreMessageAnchor(anchor) {
    if (!anchor) return;
    const box = $('#messages');
    // 只有在同一列表仍然存在时才恢复，避免切换会话后误滚动。
    if (!box || box !== anchor.box) return;
    if (anchor.key && anchor.rowTop != null) {
      const row = $$('.msg-row[data-msg-key]', box)
        .find((item) => item.dataset.msgKey === anchor.key);
      if (row) {
        const delta = row.getBoundingClientRect().top - anchor.rowTop;
        if (delta) box.scrollTop += delta;
        return;
      }
    }
    box.scrollTop = anchor.scrollTop;
  }

  function resetMessageSelection() {
    const anchor = messageSelection.active
      ? captureMessageAnchor([...messageSelection.keys][0])
      : null;
    messageSelection.active = false;
    messageSelection.chatId = null;
    messageSelection.keys.clear();
    const view = $('#mainPanel .chat-view');
    if (view) {
      view.classList.remove('selecting');
      view.style.removeProperty('--msg-select-bar-height');
    }
    const box = $('#messages');
    if (box) box.classList.remove('selecting');
    $$('.msg-row.selected').forEach((row) => row.classList.remove('selected'));
    restoreMessageAnchor(anchor);
  }

  function syncMessageSelectionUi() {
    const chat = messageSelection.active ? findChatById(messageSelection.chatId) : null;
    const view = $('#mainPanel .chat-view');
    if (!messageSelection.active || !chat || !view) {
      if (view) {
        view.classList.remove('selecting');
        view.style.removeProperty('--msg-select-bar-height');
      }
      const box = $('#messages');
      if (box) box.classList.remove('selecting');
      return;
    }
    const composer = view.querySelector('.composer');
    if (composer) {
      view.style.setProperty('--msg-select-bar-height', composer.offsetHeight + 'px');
    }
    view.classList.add('selecting');
    const box = $('#messages');
    if (box) {
      box.classList.add('selecting');
      $$('.msg-row[data-msg-key]', box).forEach((row) => {
        row.classList.toggle('selected', messageSelection.keys.has(row.dataset.msgKey));
      });
    }
    const count = $('#msgSelectCount');
    if (count) count.textContent = '已选择 ' + messageSelection.keys.size + ' 条';
    $$('.msg-select-bar [data-action="select-copy"], .msg-select-bar [data-action="select-forward"], .msg-select-bar [data-action="select-delete"]')
      .forEach((button) => { button.disabled = messageSelection.keys.size === 0; });
  }

  function enterMessageSelection(chatId, key) {
    const chat = findChatById(chatId);
    if (!chat) return;
    closeModal();
    // 进入多选会隐藏输入区、给消息行加内边距，列表高度会变化。
    // 先收起输入框焦点，避免手机虚拟键盘仍占着视口。
    const active = document.activeElement;
    if (active && active.closest && active.closest('.composer') && active.blur) active.blur();
    // 记录被点击消息的屏幕位置，布局更新后把它滚回原位，避免消息跳动。
    const anchor = captureMessageAnchor(key);
    messageSelection.active = true;
    messageSelection.chatId = chat.id;
    messageSelection.keys.clear();
    if (key) messageSelection.keys.add(String(key));
    syncMessageSelectionUi();
    restoreMessageAnchor(anchor);
    // 多选状态占一条真实历史项，浏览器返回时天然退回到会话内容页。
    navigationFeature.pushOverlay('message-selection');
  }

  function closeMessageSelection() {
    const active = messageSelection.active;
    resetMessageSelection();
    if (active) navigationFeature.dismissOverlay();
  }

  function toggleMessageSelection(chatId, key) {
    if (!messageSelection.active || messageSelection.chatId !== chatId) {
      enterMessageSelection(chatId, key);
      return;
    }
    const value = String(key);
    if (messageSelection.keys.has(value)) messageSelection.keys.delete(value);
    else messageSelection.keys.add(value);
    syncMessageSelectionUi();
  }

  function selectedMessages() {
    const chat = messageSelection.active ? findChatById(messageSelection.chatId) : null;
    if (!chat) return [];
    return [...messageSelection.keys]
      .map((key) => findMessageByKey(chat, key))
      .filter(Boolean);
  }

  async function copyMessage(chatId, messageId) {
    const chat = findChatById(chatId);
    const message = chat && findMessageByKey(chat, messageId);
    if (!chat || !message) return;
    closeModal();
    const text = messageCopyText(message);
    if (!text) {
      showToast('这条消息没有可复制的文本');
      return;
    }
    const copied = await copyTextToClipboard(text);
    showToast(copied ? '已复制' : '复制失败，请手动选择文本');
  }

  function refreshLocalChatPreview(chat) {
    const visible = filterDeletedMessages(chat, chat.messages || []);
    const last = visible[visible.length - 1];
    if (last) {
      chat.serverPreview = last.recalled
        ? '[消息已撤回]'
        : (last.self ? '我: ' : '') + messagePreviewText(last);
      chat.lastTime = last.time || chat.lastTime;
    } else {
      chat.serverPreview = '暂无消息';
      chat.lastTime = '';
    }
  }

  function deleteMessagesLocally(chat, messages) {
    if (!chat || !messages.length) return;
    const keys = new Set(messages.map((message) => messageKey(message)));
    if (chat.server && chat.serverId) {
      messages.forEach((message) => {
        if (message.serverMsgId) markMessageDeleted(chat, message);
      });
      chat.messages = (chat.messages || []).filter((message) => !keys.has(messageKey(message)));
      messageCache.set(chat.serverId, chat.messages);
    } else {
      chat.messages = (chat.messages || []).filter((message) => !keys.has(messageKey(message)));
      local.aiMessages = chat.messages;
      saveLocal();
    }
    refreshLocalChatPreview(chat);
  }

  async function persistServerDeletes(chat, messages) {
    if (!chat || !chat.server || !chat.serverId) return;
    const ids = messages
      .filter((message) => message.serverMsgId)
      .map((message) => String(message.serverMsgId));
    if (!ids.length) return;
    await window.HCApi.request('/conversations/' + chat.serverId + '/messages/delete', {
      method: 'POST', body: { messageIds: ids }
    });
  }

  async function deleteMessage(chatId, messageId) {
    const chat = findChatById(chatId);
    const message = chat && findMessageByKey(chat, messageId);
    if (!chat || !message) return;
    if (!confirm('删除这条消息？会同步到当前账号的所有设备，不影响对方')) return;
    closeModal();
    try {
      await persistServerDeletes(chat, [message]);
      deleteMessagesLocally(chat, [message]);
      refreshMessages();
      renderListContent();
      showToast('消息已删除');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteConversationForMe() {
    const chat = activeChat();
    if (!chat || !chat.server) {
      showToast('该会话不支持删除');
      return;
    }
    if (!confirm('删除这个会话？会同步到当前账号的所有设备，以后有新消息会重新出现')) return;
    try {
      await window.HCApi.request('/conversations/' + chat.serverId, { method: 'DELETE' });
      handleConversationDeleted({ conversationId: chat.serverId });
      showToast('会话已删除');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function favoritePreview(favorite) {
    if (favorite.messageType === 'IMAGE') {
      try {
        const image = JSON.parse(favorite.content || '{}');
        if (image.url) {
          return '<img class="favorite-thumb" src="' + esc(image.url) +
            '" alt="图片" data-action="preview-image" data-url="' + esc(image.url) + '">';
        }
      } catch (e) { /* ignore */ }
      return '<span class="favorite-text">[图片]</span>';
    }
    if (favorite.messageType === 'FILE') {
      try {
        const file = JSON.parse(favorite.content || '{}');
        return '<span class="favorite-text">[文件] ' + esc(file.fileName || '') + '</span>';
      } catch (e) { /* ignore */ }
      return '<span class="favorite-text">[文件]</span>';
    }
    return '<div class="favorite-text">' + esc(favorite.content || '') + '</div>';
  }

  async function openFavorites() {
    try {
      const favorites = await window.HCApi.request('/favorites?limit=100');
      const rows = (favorites || []).length
        ? favorites.map((favorite) =>
            '<div class="favorite-row"><div class="favorite-main">' +
              '<div class="favorite-meta">' + esc(favorite.senderName || '消息') + ' · ' +
                esc(formatListTime(favorite.createdAt)) + '</div>' +
              favoritePreview(favorite) +
            '</div><button class="btn-soft danger" data-action="delete-favorite" data-id="' +
              favorite.id + '">删除</button></div>').join('')
        : '<div class="empty" style="padding:18px">还没有收藏消息</div>';
      showModal('<h3>消息收藏</h3>' +
        '<div class="favorite-list">' + rows + '</div>' +
        '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">关闭</button></div>');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteFavorite(favoriteId) {
    try {
      await window.HCApi.request('/favorites/' + favoriteId, { method: 'DELETE' });
      showToast('收藏已删除');
      await openFavorites();
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function favoriteMessage(chatId, messageId) {
    const chat = findChatById(chatId);
    const message = chat && findMessageByKey(chat, messageId);
    if (!chat || !message || !message.serverMsgId) return;
    closeModal();
    try {
      await window.HCApi.request('/conversations/' + chat.serverId +
        '/messages/' + message.serverMsgId + '/favorite', { method: 'POST' });
      showToast('已收藏');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function copySelectedMessages() {
    const messages = selectedMessages();
    const text = messages.map(messageCopyText).filter(Boolean).join('\n');
    if (!text) {
      showToast('选中的消息没有可复制的文本');
      return;
    }
    const copied = await copyTextToClipboard(text);
    showToast(copied ? '已复制 ' + messages.length + ' 条消息' : '复制失败，请手动选择文本');
  }

  async function deleteSelectedMessages() {
    const chat = messageSelection.active ? findChatById(messageSelection.chatId) : null;
    const messages = selectedMessages();
    if (!chat || !messages.length) {
      showToast('请先选择消息');
      return;
    }
    if (!confirm('删除选中的 ' + messages.length +
        ' 条消息？会同步到当前账号的所有设备，不影响对方')) return;
    try {
      await persistServerDeletes(chat, messages);
      deleteMessagesLocally(chat, messages);
      closeMessageSelection();
      refreshMessages();
      renderListContent();
      showToast('已删除 ' + messages.length + ' 条消息');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function selectedForwardableMessages() {
    return selectedMessages()
      .filter((message) => message.serverMsgId && !message.recalled)
      .sort((a, b) => {
        const sa = a.seq == null ? Number.MAX_SAFE_INTEGER : Number(a.seq);
        const sb = b.seq == null ? Number.MAX_SAFE_INTEGER : Number(b.seq);
        return sa - sb;
      });
  }

  function openForwardSelectedModal() {
    const chat = messageSelection.active ? findChatById(messageSelection.chatId) : null;
    const messages = selectedForwardableMessages();
    if (!chat || !messages.length) {
      showToast('选中的消息暂不能转发');
      return;
    }
    const targets = state.chats.filter((item) => item.server && item.type !== 'ai');
    if (!targets.length) {
      showToast('没有可转发的会话');
      return;
    }
    closeModal();
    showModal('<h3>转发 ' + messages.length + ' 条消息到</h3>' +
      '<div class="forward-list">' +
        targets.map((target) =>
          '<button class="forward-target" type="button" data-action="forward-selected-to" ' +
          'data-target-chat="' + target.id + '">' +
          avatarHtml(target, 'sm') + '<span>' + esc(target.name) + '</span></button>').join('') +
      '</div>' +
      '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">取消</button></div>');
  }

  async function forwardSelectedTo(targetChatId) {
    if (forwardingSelected) return;
    const source = messageSelection.active ? findChatById(messageSelection.chatId) : null;
    const target = findChatById(targetChatId);
    const messages = selectedForwardableMessages();
    if (!source || !source.server || !target || !target.server || !messages.length) {
      showToast('选中的消息暂不能转发');
      return;
    }
    closeModal();
    forwardingSelected = true;
    const batch = 'fs_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    let ok = 0;
    const failed = new Set();
    for (let i = 0; i < messages.length; i += 1) {
      const message = messages[i];
      try {
        await window.HCApi.request(
          '/conversations/' + source.serverId + '/messages/' + message.serverMsgId + '/forward',
          {
            method: 'POST',
            body: {
              requestId: batch + '_' + i,
              targetConversationIds: [target.serverId]
            }
          });
        ok += 1;
      } catch (e) {
        failed.add(messageKey(message));
      }
      if (i < messages.length - 1) await new Promise((resolve) => setTimeout(resolve, 60));
    }
    forwardingSelected = false;
    if (!failed.size) {
      closeMessageSelection();
      showToast('已转发 ' + ok + ' 条消息给 ' + target.name);
      return;
    }
    messageSelection.keys.clear();
    failed.forEach((key) => messageSelection.keys.add(key));
    syncMessageSelectionUi();
    showToast(ok
      ? '已转发 ' + ok + ' 条，' + failed.size + ' 条失败'
      : '转发失败，请稍后重试');
  }

  function handleMessageDragStart(event) {
    if (event.target.closest && event.target.closest('#messages .msg-row')) {
      event.preventDefault();
    }
  }

  function handleMessageSelectStart(event) {
    if (event.target.closest && event.target.closest('#messages .msg-row')) {
      event.preventDefault();
    }
  }

  function handleMessageContextMenu(event) {
    const inMessages = event.target.closest ? event.target.closest('#messages, #aiMessages') : null;
    if (!inMessages) return;
    // 消息区域禁用浏览器原生菜单；操作由双击触发。
    event.preventDefault();
  }

  function handleMessageDoubleClick(event) {
    // 双击由 click 时间窗口统一处理，这里只阻止浏览器双击选中/缩放。
    if (event.target.closest && event.target.closest('#messages .msg-row[data-msg-key]')) {
      event.preventDefault();
    }
  }

  function quoteMessage(chatId, messageId) {
    const chat = findChatById(chatId);
    const message = chat && findServerMessage(chat, messageId);
    if (!chat || !message) return;
    const draft = $('#msgInput') ? $('#msgInput').value : '';
    chat.quoteTarget = {
      messageId: message.serverMsgId,
      senderId: message.senderId,
      senderName: message.self ? '我' : senderEntity(chat, message).name,
      preview: messagePreviewText(message).slice(0, 120)
    };
    closeModal();
    render();
    const input = $('#msgInput');
    if (input) {
      input.value = draft;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    }
  }

  function cancelQuote() {
    const chat = activeChat();
    if (!chat) return;
    const draft = $('#msgInput') ? $('#msgInput').value : '';
    chat.quoteTarget = null;
    render();
    const input = $('#msgInput');
    if (input) {
      input.value = draft;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    }
  }

  function jumpToMessage(messageId) {
    const row = document.getElementById('m_' + messageId);
    if (!row) {
      showToast('原消息不在当前已加载的消息中');
      return;
    }
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.classList.add('msg-highlight');
    setTimeout(() => row.classList.remove('msg-highlight'), 1400);
  }

  async function recallMessage(chatId, messageId) {
    const chat = findChatById(chatId);
    const message = chat && findServerMessage(chat, messageId);
    if (!chat || !message) return;
    if (!confirm('撤回这条消息？')) return;
    try {
      const recalled = await window.HCApi.request(
        '/conversations/' + chat.serverId + '/messages/' + messageId + '/recall',
        { method: 'POST' });
      closeModal();
      handleRecall({
        conversationId: chat.serverId,
        serverMsgId: recalled.id || messageId,
        seq: recalled.seq
      });
      showToast('已撤回');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function openForwardModal(chatId, messageId) {
    const chat = findChatById(chatId);
    const message = chat && findServerMessage(chat, messageId);
    if (!chat || !message) return;
    const targets = state.chats.filter((item) => item.server && item.type !== 'ai');
    closeModal();
    showModal('<h3>转发到</h3>' +
      '<div class="forward-list">' +
        targets.map((target) =>
          '<button class="forward-target" data-action="forward-to" data-source-chat="' + chat.id +
          '" data-target-chat="' + target.id + '" data-msg="' + esc(message.serverMsgId) + '">' +
          avatarHtml(target, 'sm') + '<span>' + esc(target.name) + '</span></button>').join('') +
      '</div>' +
      '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">取消</button></div>');
  }

  async function forwardMessage(sourceChatId, targetChatId, messageId) {
    const source = findChatById(sourceChatId);
    const target = findChatById(targetChatId);
    if (!source || !target || !target.server) return;
    closeModal();
    try {
      await window.HCApi.request(
        '/conversations/' + source.serverId + '/messages/' + messageId + '/forward',
        {
          method: 'POST',
          body: {
            requestId: 'f_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
            targetConversationIds: [target.serverId]
          }
        });
      showToast('已转发给 ' + target.name);
    } catch (e) {
      handleLoadError(e);
    }
  }

  function openMentionModal() {
    const chat = activeChat();
    if (!chat || chat.type !== 'group') return;
    const members = (chat.members || []).filter((member) =>
      String(member.id) !== String(state.me.id));
    if (!members.length) {
      showToast('群成员还没加载完成');
      return;
    }
    showModal('<h3>提醒谁</h3>' +
      '<div class="mention-list">' + members.map((member) =>
        '<button class="mention-target" data-action="insert-mention" data-user="' + esc(member.id) +
        '" data-name="' + esc(member.name) + '">' + avatarHtml(member, 'sm') +
        '<span>' + esc(member.name) + '</span></button>').join('') +
      '</div><div class="modal-actions"><button class="btn-soft" data-action="modal-close">取消</button></div>');
  }

  function insertMention(userId, name) {
    const chat = activeChat();
    const input = $('#msgInput');
    if (!chat || !input) return;
    const start = input.selectionStart == null ? input.value.length : input.selectionStart;
    const end = input.selectionEnd == null ? input.value.length : input.selectionEnd;
    const token = '@' + name + ' ';
    input.value = input.value.slice(0, start) + token + input.value.slice(end);
    const cursor = start + token.length;
    input.setSelectionRange(cursor, cursor);
    chat.pendingMentions = chat.pendingMentions || [];
    if (!chat.pendingMentions.some((item) => String(item.id) === String(userId))) {
      chat.pendingMentions.push({ id: String(userId), name });
    }
    closeModal();
    input.focus();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function sendCurrentMessage() {
    const chat = activeChat();
    const input = $('#msgInput');
    if (!chat || !input) return;
    const text = input.value.trim();
    if (!text) return;

    input.value = '';
    input.style.height = '26px';

    const clientMsgId = 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const quoteTarget = chat.quoteTarget || null;
    const pendingMentions = (chat.pendingMentions || [])
      .filter((mention) => text.includes('@' + mention.name));
    const quote = quoteTarget ? {
      messageId: String(quoteTarget.messageId),
      senderId: quoteTarget.senderId == null ? '' : String(quoteTarget.senderId),
      snippet: quoteTarget.preview || '',
      type: 'TEXT'
    } : null;
    const mentions = pendingMentions.map((mention) => String(mention.id));
    const temp = {
      id: 'tmp_' + clientMsgId, clientMsgId, self: true, type: 'text',
      text, time: timeNow(), status: '发送中', seq: null,
      quote, mentions
    };
    chat.quoteTarget = null;
    chat.pendingMentions = [];
    chat.messages = chat.messages || [];
    chat.messages.push(temp);
    chat.serverPreview = '我: ' + text;
    chat.lastTime = temp.time;
    messageCache.set(chat.serverId, chat.messages);
    refreshMessages();
    renderListContent();

    const frame = {
      type: 'SEND', conversationId: chat.serverId,
      clientMsgId, contentType: 'TEXT', content: text
    };
    if (quote) frame.quoteMessageId = quote.messageId;
    if (mentions.length) frame.mentions = mentions;
    const sent = wsClient && wsClient.send(frame);
    if (!sent) {
      sendViaRest(chat, clientMsgId, 'TEXT', text, temp, quote, mentions);
    }

    setTimeout(() => {
      if (temp.status === '发送中') {
        temp.status = '发送超时';
        if (isActiveChat(chat.id)) refreshMessages();
      }
    }, 12000);
  }

  async function sendViaRest(chat, clientMsgId, contentType, content, temp, quote, mentions) {
    try {
      const body = { clientMsgId, contentType, content };
      if (quote && quote.messageId) body.quoteMessageId = quote.messageId;
      if (mentions && mentions.length) body.mentions = mentions;
      const message = await window.HCApi.request('/conversations/' + chat.serverId + '/messages', {
        method: 'POST',
        body
      });
      handleAck({
        clientMsgId,
        serverMsgId: message.id,
        conversationId: message.conversationId,
        seq: message.seq,
        createdAt: message.createdAt
      });
    } catch (e) {
      temp.status = '发送失败';
      showToast(e.message || '发送失败');
      if (isActiveChat(chat.id)) refreshMessages();
    }
  }

  function pickChatAttachment(kind) {
    const input = document.createElement('input');
    input.type = 'file';
    const imageExt = '.jpg,.jpeg,.png,.webp,.gif';
    // 按扩展名筛选比 MIME 更兼容不同系统的文件对话框
    input.accept = kind === 'IMAGE'
      ? imageExt
      : imageExt + ',.pdf,.zip,.txt,.md,.doc,.docx,.xls,.xlsx,.ppt,.pptx';
    input.style.display = 'none';
    document.body.appendChild(input);
    input.onchange = () => {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return;
      // 从“发送文件”入口选择图片时，自动按图片消息发送，展示为缩略图
      const isImage = String(file.type || '').startsWith('image/')
        || /\.(jpe?g|png|webp|gif)$/i.test(file.name || '');
      sendServerAttachment(activeChat(), file, isImage ? 'IMAGE' : 'FILE');
    };
    input.click();
  }

  async function sendServerAttachment(chat, file, kind) {
    if (!chat || !chat.server) return;
    // 当前版本的附件发送不携带引用；避免残留引用条
    chat.quoteTarget = null;
    const maxBytes = kind === 'IMAGE' ? 5 * 1024 * 1024 : 20 * 1024 * 1024;
    if (file.size > maxBytes) {
      showToast(kind === 'IMAGE' ? '图片不能超过 5MB' : '文件不能超过 20MB');
      return;
    }
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('purpose', kind === 'IMAGE' ? 'CHAT_IMAGE' : 'CHAT_FILE');
      const uploaded = await window.HCApi.request('/files/upload', {
        method: 'POST', body: form
      });
      const content = JSON.stringify({
        url: uploaded.url,
        objectKey: uploaded.objectKey,
        fileName: file.name,
        sizeBytes: uploaded.sizeBytes,
        contentType: uploaded.contentType
      });
      const clientMsgId = 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const temp = {
        id: 'tmp_' + clientMsgId, clientMsgId, self: true,
        type: kind === 'IMAGE' ? 'image' : 'file',
        imageUrl: kind === 'IMAGE' ? uploaded.url : '',
        fileUrl: kind === 'FILE' ? uploaded.url : '',
        fileName: file.name, fileSize: formatBytes(uploaded.sizeBytes),
        label: file.name, time: timeNow(), status: '发送中', seq: null
      };
      chat.messages = chat.messages || [];
      chat.messages.push(temp);
      chat.serverPreview = kind === 'IMAGE' ? '我: [图片]' : '我: [文件] ' + file.name;
      chat.lastTime = temp.time;
      messageCache.set(chat.serverId, chat.messages);
      refreshMessages();
      renderListContent();

      const sent = wsClient && wsClient.send({
        type: 'SEND', conversationId: chat.serverId, clientMsgId,
        contentType: kind, content
      });
      if (!sent) {
        sendViaRest(chat, clientMsgId, kind, content, temp);
      }
      setTimeout(() => {
        if (temp.status === '发送中') {
          temp.status = '发送超时';
          if (isActiveChat(chat.id)) refreshMessages();
        }
      }, 12000);
    } catch (e) {
      handleLoadError(e);
    }
  }

  function sendImage() {
    const chat = activeChat();
    if (!chat) return;
    if (chat.server) {
      pickChatAttachment('IMAGE');
      return;
    }
    local.aiMessages.push({
      id: uid('ai'), self: true, type: 'image', time: timeNow(),
      grad: pick(IMG_GRADS), emoji: pick(['🌄', '🍜', '📸', '🎨', '🐳']), label: '图片'
    });
    saveLocal();
    refreshMessages();
    renderListContent();
    simulateLocalReply(chat);
  }

  function sendFile() {
    const chat = activeChat();
    if (!chat) return;
    if (chat.server) {
      pickChatAttachment('FILE');
      return;
    }
    const files = [
      { fileName: '产品原型说明_v2.pdf', fileSize: '2.4 MB' },
      { fileName: '接口设计草案.md', fileSize: '18 KB' },
      { fileName: '压测报告_2026-11.xlsx', fileSize: '860 KB' }
    ];
    const file = pick(files);
    local.aiMessages.push({
      id: uid('ai'), self: true, type: 'file', time: timeNow(),
      fileName: file.fileName, fileSize: file.fileSize
    });
    saveLocal();
    refreshMessages();
    renderListContent();
    simulateLocalReply(chat);
  }

  function simulateLocalReply(chat) {
    setTimeout(() => {
      local.aiMessages.push({
        id: uid('ai'), self: false, type: 'text', time: timeNow(),
        text: '收到你的文件/图片啦（演示）。接入 M5 后，我可以读取文件内容并结合知识库回答。'
      });
      saveLocal();
      if (isActiveChat(chat.id)) refreshMessages();
      renderListContent();
    }, 1200);
  }

  function openRedPacketModal() {
    const chat = activeChat();
    if (!chat) return;
    if (chat.server) {
      const single = chat.type === 'friend';
      const typeField = single
        ? '<input type="hidden" name="type" value="NORMAL">' +
          '<div class="field"><label>红包类型</label><input value="普通红包（单聊）" disabled></div>'
        : '<div class="field"><label>红包类型</label><select name="type">' +
          '<option value="LUCKY">拼手气红包</option><option value="NORMAL">普通红包</option></select></div>';
      const countField = single
        ? '<div class="field"><label>红包个数</label><input name="count" type="number" value="1" readonly></div>'
        : '<div class="field"><label>红包个数</label><input name="count" type="number" min="1" max="100" step="1" value="5" required></div>';
      showModal(
        '<h3>发红包 · ' + esc(chat.name) + '</h3>' +
        '<form id="redPacketForm">' +
          '<div class="setting-row"><div class="setting-label">钱包余额</div>' +
            '<div style="display:flex;align-items:center;gap:10px"><span id="packetWalletBalance">' + esc(walletText()) + '</span>' +
            '<button type="button" class="btn-soft" data-action="recharge-wallet">充值</button></div></div>' +
          typeField +
          '<div class="field-row">' +
            '<div class="field"><label>总金额（元）</label><input name="amount" type="number" min="0.01" step="0.01" value="8.88" required></div>' +
            countField +
          '</div>' +
          '<div class="field"><label>祝福语</label><input name="blessing" value="恭喜发财，大吉大利" maxlength="30"></div>' +
          '<div class="modal-actions"><button type="button" class="btn-soft" data-action="modal-close">取消</button>' +
            '<button type="submit" class="btn-primary">塞钱进红包</button></div>' +
        '</form>'
      );
      return;
    }
    showModal(
      '<h3>发红包 · ' + esc(chat.name) + '</h3>' +
      '<form id="redPacketForm">' +
        '<div class="field"><label>红包类型</label><select name="type">' +
          '<option value="lucky">拼手气红包</option><option value="normal">普通红包</option></select></div>' +
        '<div class="field-row">' +
          '<div class="field"><label>总金额（元）</label><input name="amount" type="number" min="0.01" step="0.01" value="88.00" required></div>' +
          '<div class="field"><label>红包个数</label><input name="count" type="number" min="1" step="1" value="8" required></div>' +
        '</div>' +
        '<div class="field"><label>祝福语</label><input name="blessing" value="恭喜发财，大吉大利" maxlength="30"></div>' +
        '<div class="modal-actions"><button type="button" class="btn-soft" data-action="modal-close">取消</button>' +
          '<button type="submit" class="btn-primary">塞钱进红包</button></div>' +
      '</form>'
    );
  }

  async function submitRedPacket(form) {
    const chat = activeChat();
    if (!chat) return;
    if (chat.server) {
      await submitServerRedPacket(chat, form);
      return;
    }
    const data = new FormData(form);
    const amount = Number(data.get('amount'));
    const count = Math.floor(Number(data.get('count')));
    const type = String(data.get('type') || 'lucky');
    const blessing = String(data.get('blessing') || '').trim() || '恭喜发财，大吉大利';
    if (!(amount > 0) || !(count >= 1) || amount < count * 0.01) {
      showToast('金额或个数不合法');
      return;
    }
    const message = {
      id: uid('ai'), self: true, type: 'redpacket', time: timeNow(),
      packet: { blessing, amount, count, type, claimed: false, claimedCount: 0 }
    };
    local.aiMessages.push(message);
    saveLocal();
    closeModal();
    refreshMessages();
    renderListContent();
    showToast('红包已发出（演示）');

    setTimeout(() => {
      if (!local.aiMessages.find((item) => item.id === message.id)) return;
      const packet = message.packet;
      packet.claimedCount = Math.min(packet.count, (packet.claimedCount || 0) + 1 + Math.floor(Math.random() * 2));
      local.aiMessages.push({
        id: uid('ai'), type: 'system', time: timeNow(),
        text: 'HelloChat AI 领取了你的红包'
      });
      saveLocal();
      if (isActiveChat(chat.id)) refreshMessages();
      renderListContent();
    }, 2600);
  }

  async function submitServerRedPacket(chat, form) {
    const data = new FormData(form);
    const amountYuan = Number(data.get('amount'));
    const single = chat.type === 'friend';
    const count = single ? 1 : Math.floor(Number(data.get('count')));
    const type = single ? 'NORMAL' : String(data.get('type') || 'LUCKY').trim().toUpperCase();
    const blessing = String(data.get('blessing') || '').trim() || '恭喜发财，大吉大利';
    const totalAmountCents = Math.round(amountYuan * 100);
    if (!(totalAmountCents >= 1) || !(count >= 1) || totalAmountCents < count) {
      showToast('金额或个数不合法（每个红包至少 1 分）');
      return;
    }
    if (state.wallet.loaded && totalAmountCents > state.wallet.balanceCents) {
      showToast('钱包余额不足，请先充值');
      return;
    }
    try {
      await window.HCApi.request('/redpackets', {
        method: 'POST',
        body: {
          conversationId: chat.serverId,
          type,
          totalAmountCents,
          count,
          blessing,
          clientRequestId: uid('rp')
        }
      });
      closeModal();
      showToast('红包已发出 🧧');
      refreshWallet().catch(() => {});
      await refreshConversations();
      const current = state.chats.find((item) => item.serverId === chat.serverId);
      if (current && isActiveChat(current.id)) {
        await loadMessages(current, false);
        refreshMessages();
      }
      renderListContent();
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function showRedPacketDetail(packetId) {
    try {
      const detail = await window.HCApi.request('/redpackets/' + packetId);
      const statusText = detail.status === 'ACTIVE' ? '进行中'
        : detail.status === 'EMPTY' ? '已领完' : '已过期';
      const records = (detail.records || []).map((record) =>
        '<div class="request-row"><div class="request-info">' +
        '<div class="request-name">' + esc(record.nickname || record.userId) + '</div>' +
        '<div class="request-msg">' + esc(formatListTime(record.claimedAt)) + '</div></div>' +
        '<div>¥' + (Number(record.amountCents) / 100).toFixed(2) + '</div></div>'
      ).join('') || '<div class="empty" style="padding:16px">暂无领取记录</div>';
      showModal(
        '<h3>红包详情</h3>' +
        '<div class="setting-card"><h4>' + esc(detail.blessing) + '</h4>' +
          '<div class="setting-row"><div class="setting-label">总金额</div>' +
          '<div>¥' + (Number(detail.totalAmountCents) / 100).toFixed(2) + '</div></div>' +
          '<div class="setting-row"><div class="setting-label">领取情况</div>' +
          '<div>' + detail.claimedCount + '/' + detail.totalCount + ' · ' + statusText + '</div></div>' +
          '<div class="setting-row"><div class="setting-label">已领取金额</div>' +
          '<div>¥' + (Number(detail.claimedAmountCents) / 100).toFixed(2) + '</div></div>' +
        '</div>' +
        '<div class="setting-card"><h4>领取记录</h4>' + records + '</div>' +
        '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">关闭</button></div>'
      );
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function claimPacket(chatId, messageId) {
    const chat = state.chats.find((item) => item.id === chatId);
    if (!chat) return;
    const message = (chat.messages || []).find((item) => item.id === messageId);
    if (!message || message.type !== 'redpacket') return;
    const packet = message.packet || {};

    if (chat.type === 'ai') {
      if (message.self) {
        showToast('红包已被领取 ' + (packet.claimedCount || 0) + '/' + packet.count);
        return;
      }
      if (packet.claimed) {
        showToast('这个红包你已经领过啦');
        return;
      }
      const share = Math.max(0.01, (packet.amount / packet.count) * (0.6 + Math.random() * 1.1));
      const amount = Math.min(share, packet.amount).toFixed(2);
      packet.claimed = true;
      packet.claimedCount = Math.min(packet.count, (packet.claimedCount || 0) + 1);
      chat.messages.push({ id: uid('ai'), type: 'system', time: timeNow(), text: '你领取了 HelloChat AI 的红包' });
      saveLocal();
      refreshMessages();
      showToast('🧧 抢到 ¥' + amount + '，已存入零钱（演示）');
      return;
    }

    if (!packet.packetId) {
      showToast('红包信息缺失，请刷新后重试');
      return;
    }
    if (message.self) {
      await showRedPacketDetail(packet.packetId);
      return;
    }
    if (packet.claimed) {
      showToast('你已经领取过该红包');
      return;
    }

    try {
      const claim = await window.HCApi.request('/redpackets/' + packet.packetId + '/claim', {
        method: 'POST'
      });
      packet.claimed = true;
      packet.claimedAmount = Number(claim.amountCents);
      refreshMessages();
      renderListContent();
      showToast(claim.alreadyClaimed
        ? '你已经领取过 ¥' + (Number(claim.amountCents) / 100).toFixed(2)
        : '🧧 抢到 ¥' + (Number(claim.amountCents) / 100).toFixed(2) + '，钱包稍后到账');
      setTimeout(() => refreshWallet().catch(() => {}), 1500);
      refreshConversations().catch(() => {});
    } catch (e) {
      if (e.status === 409) {
        try {
          const detail = await window.HCApi.request('/redpackets/' + packet.packetId);
          if (detail.claimedByMe) {
            packet.claimed = true;
            packet.claimedAmount = Number(detail.myAmountCents);
            refreshMessages();
            renderListContent();
            showToast('你已经领取过 ¥' + (Number(detail.myAmountCents) / 100).toFixed(2));
            return;
          }
          if (detail.status === 'EXPIRED') {
            showToast('红包已过期');
            return;
          }
          if (Number(detail.remainCount) === 0) {
            showToast('红包已被领完');
            return;
          }
        } catch (ignored) { /* fall through */ }
      }
      showToast(e.message || '领取失败');
    }
  }

  /* ---------------- 群聊操作 ---------------- */
  /* ---------------- 弹窗 ---------------- */
  function closeModal() {
    if (knowledgeFeature) knowledgeFeature.stopPolling();
    const root = $('#modalRoot');
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  /* ---------------- 找好友 / 跳转 ---------------- */
  function go(nextView) {
    resetMessageSelection();
    if (nextView !== 'ai') aiFeature.exitSelection();
    view = nextView;
    // 手机端点击底部导航时回到列表页；聊天/联系人详情由 openChat/selectContact 打开
    if (nextView === 'chats' || nextView === 'contacts' || nextView === 'ai') {
      mobileContentOpen = false;
    }
    if (nextView === 'contacts' && !selectedContactId && state.contacts.friends.length) {
      selectedContactId = state.contacts.friends[0].id;
    }
    detailOpen = false;
    listQuery = '';
    render();
    if (nextView === 'ai') {
      aiFeature.loadConversations().catch((e) => handleLoadError(e));
    }
    if (nextView === 'contacts') {
      refreshContacts().then(() => render()).catch(() => {});
    }
    if (nextView === 'chats') {
      refreshConversations().then(() => {
        softRender();
        const chat = activeChat();
        if (chat && chat.server) loadMessages(chat, true);
      }).catch(() => {});
    }
    if (nextView === 'moments') {
      momentsFeature.refresh().catch((e) => handleLoadError(e));
    }
    navigationFeature.push();
  }

  function openChat(id) {
    const chat = state.chats.find((item) => item.id === id);
    if (!chat) return;
    const replace = view === 'chats' && mobileContentOpen;
    resetMessageSelection();
    state.activeChat = id;
    chat.unread = 0;
    view = 'chats';
    detailOpen = false;
    mobileContentOpen = true;
    render();
    // 进入会话不自动聚焦输入框，避免打开聊天就弹出手机键盘
    if (chat.server) {
      if (chat.type === 'group') loadGroupDetail(chat);
      loadMessages(chat, true);
    }
    updateBadges();
    navigationFeature.push({ replace });
  }

  function selectContact(id) {
    const replace = view === 'contacts' && mobileContentOpen;
    selectedContactId = id;
    view = 'contacts';
    mobileContentOpen = true;
    render();
    navigationFeature.push({ replace });
  }

  /* ---------------- 浏览器历史 / 页面内返回 ---------------- */
  function captureNavigationSnapshot() {
    return {
      view,
      activeChat: state.activeChat || null,
      mobileContentOpen: Boolean(mobileContentOpen),
      detailOpen: Boolean(detailOpen),
      selectedContactId: selectedContactId == null ? null : String(selectedContactId),
      ai: aiFeature.getNavigationSnapshot()
    };
  }

  async function restoreNavigationSnapshot(snapshot) {
    if (!snapshot) return;
    resetMessageSelection();
    view = snapshot.view || 'chats';
    state.activeChat = snapshot.activeChat || null;
    mobileContentOpen = Boolean(snapshot.mobileContentOpen);
    detailOpen = Boolean(snapshot.detailOpen);
    selectedContactId = snapshot.selectedContactId || null;
    if (view === 'ai') {
      await aiFeature.restoreNavigationSnapshot(snapshot.ai, {
        contentOpen: mobileContentOpen
      });
    }
    render();
  }

  function isTopLevelView() {
    if (view === 'chats') return !mobileContentOpen && !detailOpen;
    if (view === 'contacts') return !mobileContentOpen;
    if (view === 'moments') return true;
    if (view === 'ai') return !mobileContentOpen;
    return false;
  }

  function backToChatList() {
    const previous = navigationFeature.previousSnapshot();
    if (previous && previous.view === 'chats'
        && !previous.mobileContentOpen && !previous.detailOpen) {
      navigationFeature.back();
      return;
    }
    mobileContentOpen = false;
    detailOpen = false;
    render();
    navigationFeature.replaceCurrent();
  }

  function backToContactsList() {
    const previous = navigationFeature.previousSnapshot();
    if (previous && previous.view === 'contacts' && !previous.mobileContentOpen) {
      navigationFeature.back();
      return;
    }
    mobileContentOpen = false;
    render();
    navigationFeature.replaceCurrent();
  }

  function backToAiList() {
    const previous = navigationFeature.previousSnapshot();
    if (previous && previous.view === 'ai' && !previous.mobileContentOpen) {
      navigationFeature.back();
      return;
    }
    aiFeature.backToList();
    navigationFeature.replaceCurrent();
  }

  function backToKnowledgeParent() {
    const previous = navigationFeature.previousSnapshot();
    if (previous && previous.view === 'ai') {
      navigationFeature.back();
      return;
    }
    view = 'ai';
    mobileContentOpen = true;
    render();
    navigationFeature.replaceCurrent();
  }

  function backToChatDetailClosed() {
    const previous = navigationFeature.previousSnapshot();
    if (previous && previous.view === 'chats'
        && String(previous.activeChat || '') === String(state.activeChat || '')
        && !previous.detailOpen) {
      navigationFeature.back();
      return;
    }
    detailOpen = false;
    render();
    navigationFeature.replaceCurrent();
  }

  function backFromContent(target) {
    if (view === 'chats' && (mobileContentOpen || detailOpen)) {
      const targetIsChatList = target && target.view === 'chats'
        && !target.mobileContentOpen && !target.detailOpen;
      const targetIsDetailClosed = target && target.view === 'chats'
        && String(target.activeChat || '') === String(state.activeChat || '')
        && target.mobileContentOpen && !target.detailOpen;
      if (targetIsChatList || (detailOpen && targetIsDetailClosed)) return false;
      mobileContentOpen = false;
      detailOpen = false;
      render();
      return true;
    }
    if (view === 'contacts' && mobileContentOpen) {
      if (target && target.view === 'contacts' && !target.mobileContentOpen) return false;
      mobileContentOpen = false;
      render();
      return true;
    }
    if (view === 'ai' && mobileContentOpen) {
      if (target && target.view === 'ai' && !target.mobileContentOpen) return false;
      aiFeature.backToList();
      return true;
    }
    if (view === 'knowledge') {
      if (target && target.view === 'ai') return false;
      view = 'ai';
      mobileContentOpen = true;
      render();
      return true;
    }
    if (!target && (view === 'settings' || view === 'moments')) {
      view = 'chats';
      mobileContentOpen = false;
      detailOpen = false;
      render();
      return true;
    }
    return false;
  }

  function hasTransientOverlay() {
    const modal = $('#modalRoot');
    return Boolean($('#msgActionPop'))
      || Boolean(modal && !modal.classList.contains('hidden'))
      || callFeature.isOpen()
      || messageSelection.active
      || aiFeature.isSelectionMode();
  }

  function closeTransientOverlays() {
    // 每次返回只关闭最上面的一层，避免多选和弹窗同时被清掉。
    if ($('#msgActionPop')) {
      closeMessageActions();
      return;
    }
    const modal = $('#modalRoot');
    if (modal && !modal.classList.contains('hidden')) {
      closeModal();
      return;
    }
    if (callFeature.isOpen()) {
      callFeature.close();
      return;
    }
    if (messageSelection.active) {
      resetMessageSelection();
      return;
    }
    if (aiFeature.isSelectionMode()) {
      aiFeature.exitSelection();
      aiFeature.renderConversationList();
    }
  }

  function navigateBack() {
    navigationFeature.back();
  }

  /* ---------------- Toast ---------------- */
  /* ---------------- 事件处理 ---------------- */
  function handleClick(event) {
    const target = event.target;

    // 双击消息打开操作弹窗（移动端为连续两次轻点）。
    if (!messageSelection.active) {
      const row = target.closest ? target.closest('#messages .msg-row[data-msg-key]') : null;
      const interactive = target.closest ? target.closest('a, button, [data-action]') : null;
      if (row && !interactive) {
        const now = Date.now();
        if (lastMessageTap && lastMessageTap.row === row
            && now - lastMessageTap.time <= 360) {
          lastMessageTap = null;
          event.preventDefault();
          event.stopPropagation();
          openMessageActions(row.dataset.chat, row.dataset.msgKey, row);
          return;
        }
        lastMessageTap = { row, time: now };
      } else {
        lastMessageTap = null;
      }
    }

    if (target.id === 'modalRoot') {
      closeModal();
      return;
    }
    if (messageSelection.active) {
      const selectedRow = target.closest('#messages .msg-row[data-msg-key]');
      if (selectedRow) {
        event.preventDefault();
        toggleMessageSelection(selectedRow.dataset.chat, selectedRow.dataset.msgKey);
        return;
      }
    }
    emojiFeature.closeOnOutside(target);

    const element = target.closest('[data-action]');
    if (!element) return;
    const action = element.dataset.action;
    if (target.closest('#msgActionPop')) closeMessageActions();

    switch (action) {
      case 'nav':
        go(element.dataset.view);
        break;
      case 'mobile-back':
        if (messageSelection.active) {
          closeMessageSelection();
          break;
        }
        if (view === 'chats') backToChatList();
        else if (view === 'contacts') backToContactsList();
        else if (view === 'ai') backToAiList();
        else if (view === 'knowledge') backToKnowledgeParent();
        else navigateBack();
        break;
      case 'open-chat':
        openChat(element.dataset.chat);
        break;
      case 'open-contact':
        selectContact(element.dataset.friend);
        break;
      case 'send':
        sendCurrentMessage();
        break;
      case 'tool-emoji':
        emojiFeature.toggle();
        break;
      case 'insert-emoji':
        emojiFeature.insert(element.dataset.emoji);
        break;
      case 'send-image':
        sendImage();
        break;
      case 'send-file':
        sendFile();
        break;
      case 'open-redpacket':
        openRedPacketModal();
        break;
      case 'load-older-messages':
        loadOlderMessages();
        break;
      case 'message-actions':
        openMessageActions(element.dataset.chat, element.dataset.msg, element.closest('.msg-row'));
        break;
      case 'quote-message':
        quoteMessage(element.dataset.chat, element.dataset.msg);
        break;
      case 'cancel-quote':
        cancelQuote();
        break;
      case 'forward-message':
        openForwardModal(element.dataset.chat, element.dataset.msg);
        break;
      case 'forward-to':
        forwardMessage(element.dataset.sourceChat, element.dataset.targetChat, element.dataset.msg);
        break;
      case 'recall-message':
        recallMessage(element.dataset.chat, element.dataset.msg);
        break;
      case 'copy-message':
        copyMessage(element.dataset.chat, element.dataset.msg);
        break;
      case 'favorite-message':
        favoriteMessage(element.dataset.chat, element.dataset.msg);
        break;
      case 'open-favorites':
        openFavorites();
        break;
      case 'delete-favorite':
        deleteFavorite(element.dataset.id);
        break;
      case 'delete-conversation':
        deleteConversationForMe();
        break;
      case 'delete-message':
        deleteMessage(element.dataset.chat, element.dataset.msg);
        break;
      case 'message-multi-select':
        enterMessageSelection(element.dataset.chat, element.dataset.msg);
        break;
      case 'select-cancel':
        closeMessageSelection();
        break;
      case 'select-copy':
        copySelectedMessages();
        break;
      case 'select-forward':
        openForwardSelectedModal();
        break;
      case 'forward-selected-to':
        forwardSelectedTo(element.dataset.targetChat);
        break;
      case 'select-delete':
        deleteSelectedMessages();
        break;
      case 'jump-quote':
        jumpToMessage(element.dataset.msg);
        break;
      case 'open-mention':
        openMentionModal();
        break;
      case 'insert-mention':
        insertMention(element.dataset.user, element.dataset.name);
        break;
      case 'claim-packet':
        claimPacket(element.dataset.chat, element.dataset.msg);
        break;
      case 'recharge-wallet':
        rechargeWallet();
        break;
      case 'toggle-detail':
        if (detailOpen) {
          backToChatDetailClosed();
        } else {
          detailOpen = true;
          render();
          navigationFeature.push();
        }
        break;
      case 'close-detail':
        backToChatDetailClosed();
        break;
      case 'call': {
        const chat = activeChat();
        if (chat) callFeature.open(element.dataset.mode, chat);
        break;
      }
      case 'call-friend': {
        const friend = state.contacts.friends.find((item) => String(item.id) === String(element.dataset.friend));
        if (friend) callFeature.open(element.dataset.mode, friend);
        break;
      }
      case 'hangup':
        callFeature.close();
        break;
      case 'list-action':
        if (view === 'ai') aiFeature.newConversation();
        else if (view === 'contacts') contactsFeature.openAddFriend();
        else groupsFeature.openCreateModal();
        break;
      case 'add-friend':
        contactsFeature.openAddFriend();
        break;
      case 'create-group':
        groupsFeature.openCreateModal();
        break;
      case 'open-group':
        groupsFeature.openByConversation(element.dataset.conversation);
        break;
      case 'open-notifications':
        notificationFeature.open();
        break;
      case 'group-edit-notice':
        groupsFeature.editNotice();
        break;
      case 'group-edit-avatar':
        groupsFeature.editAvatar();
        break;
      case 'group-edit-max':
        groupsFeature.editMaxMembers();
        break;
      case 'group-transfer-owner':
        groupsFeature.transferOwner(element.dataset.userId);
        break;
      case 'group-dissolve':
        groupsFeature.dissolve();
        break;
      case 'group-add-members':
        groupsFeature.openAddMembersModal();
        break;
      case 'group-leave':
        groupsFeature.leave();
        break;
      case 'group-kick':
        groupsFeature.kickMember(element.dataset.userId);
        break;
      case 'group-set-role':
        groupsFeature.setRole(element.dataset.userId, element.dataset.role);
        break;
      case 'group-toggle-join-mode':
        groupsFeature.toggleJoinMode();
        break;
      case 'group-toggle-mute-all':
        groupsFeature.toggleMuteAll();
        break;
      case 'group-mute-member':
        groupsFeature.openMuteModal(element.dataset.userId);
        break;
      case 'group-mute-confirm': {
        const select = $('#muteDuration');
        groupsFeature.muteMember(element.dataset.userId, select ? select.value : 3600);
        break;
      }
      case 'group-unmute-member':
        groupsFeature.unmuteMember(element.dataset.userId);
        break;
      case 'group-invite':
        groupsFeature.openInviteModal();
        break;
      case 'copy-invite':
        groupsFeature.copyInvite(element.dataset.url);
        break;
      case 'group-join-requests':
        groupsFeature.openJoinRequests();
        break;
      case 'review-join-request':
        groupsFeature.reviewJoinRequest(element.dataset.group, element.dataset.request, element.dataset.decision);
        break;
      case 'join-invite':
        groupsFeature.joinByInvite(element.dataset.code);
        break;
      case 'open-requests':
        contactsFeature.openRequests();
        break;
      case 'accept-request':
        contactsFeature.acceptRequest(element.dataset.request);
        break;
      case 'reject-request':
        contactsFeature.rejectRequest(element.dataset.request);
        break;
      case 'send-friend-request':
        contactsFeature.sendRequest(element.dataset.userId, element);
        break;
      case 'chat-with-contact':
        contactsFeature.chat(element.dataset.friend);
        break;
      case 'blacklist-contact':
      case 'unblock-friend':
        contactsFeature.toggleBlacklist(element.dataset.friend);
        break;
      case 'delete-friend':
        contactsFeature.deleteFriend(element.dataset.friend);
        break;
      case 'set-remark':
        contactsFeature.setRemark(element.dataset.friend);
        break;
      case 'toggle-friend-star':
        contactsFeature.toggleStar(element.dataset.friend);
        break;
      case 'manage-friend-tags':
        contactsFeature.manageTags(element.dataset.friend);
        break;
      case 'create-friend-tag':
        contactsFeature.createTag(element.dataset.friend);
        break;
      case 'delete-friend-tag':
        contactsFeature.deleteTag(element.dataset.tag, element.dataset.friend);
        break;
      case 'toggle-presence-mode':
        contactsFeature.togglePresence();
        break;
      case 'open-sessions':
        contactsFeature.openSessions();
        break;
      case 'revoke-session':
        contactsFeature.revokeSession(element.dataset.id);
        break;
      case 'like-moment':
        momentsFeature.toggleLike(element.dataset.moment);
        break;
      case 'comment-moment':
        momentsFeature.focusComment(element.dataset.moment);
        break;
      case 'delete-moment':
        momentsFeature.delete(element.dataset.moment);
        break;
      case 'report-moment':
        momentsFeature.report(element.dataset.moment);
        break;
      case 'reply-comment':
        momentsFeature.startReply(element.dataset.moment, element.dataset.parent,
          element.dataset.user, element.dataset.name);
        break;
      case 'delete-comment':
        momentsFeature.deleteComment(element.dataset.moment, element.dataset.comment);
        break;
      case 'cancel-reply':
        momentsFeature.cancelReply(element.dataset.moment);
        break;
      case 'preview-image':
        openImagePreview(element.dataset.url);
        break;
      case 'load-more-moments':
        momentsFeature.loadMore().catch((e) => handleLoadError(e));
        break;
      case 'clear-moment-search':
        momentsFeature.clearSearch();
        break;
      case 'open-moment-reports':
        momentsFeature.openReports();
        break;
      case 'handle-moment-report':
        momentsFeature.handleReport(element.dataset.report, element.dataset.decision);
        break;
      case 'reload-moments':
        momentsFeature.refresh().catch((e) => handleLoadError(e));
        break;
      case 'remove-moment-image':
        momentsFeature.removeImage(Number(element.dataset.index));
        break;
      case 'scroll-publish': {
        const input = $('#momentInput');
        if (input) {
          input.focus();
          input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        break;
      }
      case 'theme':
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        local.theme = state.theme;
        saveLocal();
        render();
        break;
      case 'toggle-notify':
        state.settings.notifications = !state.settings.notifications;
        local.notifications = state.settings.notifications;
        saveLocal();
        render();
        break;
      case 'open-kb-manager':
        knowledgeFeature.openManager();
        break;
      case 'open-kb-scope':
        aiFeature.openScopePicker();
        break;
      case 'reset-kb-scope':
        aiFeature.resetScope();
        break;
      case 'open-knowledge':
        closeModal();
        knowledgeFeature.openView();
        navigationFeature.push();
        break;
      case 'knowledge-back':
        backToKnowledgeParent();
        break;
      case 'open-ai-settings':
        aiFeature.openSettings();
        break;
      case 'open-ai-conversation': {
        const replace = view === 'ai' && mobileContentOpen;
        aiFeature.activateConversation(element.dataset.conv)
          .then((opened) => {
            if (opened) navigationFeature.push({ replace });
          })
          .catch((e) => handleLoadError(e));
        break;
      }
      case 'new-ai-conversation': {
        const replace = view === 'ai' && mobileContentOpen;
        aiFeature.newConversation();
        navigationFeature.push({ replace });
        break;
      }
      case 'ai-select-mode':
        aiFeature.toggleSelectMode();
        break;
      case 'ai-select-all':
        aiFeature.selectAllConversations();
        break;
      case 'ai-select-cancel':
        aiFeature.exitSelection();
        aiFeature.renderConversationList();
        break;
      case 'ai-delete-selected':
        aiFeature.deleteSelectedConversations()
          .then(() => navigationFeature.push({ replace: true }))
          .catch((e) => handleLoadError(e));
        break;
      case 'ai-conv-menu':
        aiFeature.openConversationMenu(element.dataset.conv);
        break;
      case 'rename-ai-conversation':
        aiFeature.renameConversation(element.dataset.conv);
        break;
      case 'delete-ai-conversation':
        aiFeature.deleteConversation(element.dataset.conv);
        break;
      case 'ai-back-to-list':
        backToAiList();
        break;
      case 'send-ai':
        aiFeature.send();
        break;
      case 'stop-ai':
        aiFeature.stop();
        break;
      case 'load-older-ai':
        aiFeature.loadEarlier();
        break;
      case 'ai-feedback':
        aiFeature.feedback(element.dataset.messageId, element.dataset.feedback);
        break;
      case 'ai-regenerate':
        aiFeature.regenerate();
        break;
      case 'toggle-citation': {
        const citation = element.closest('.ai-citation');
        if (citation) citation.classList.toggle('open');
        break;
      }
      case 'ai-suggestion':
        aiFeature.suggestion(element.dataset.prompt || '');
        break;
      case 'export-ai-chat':
        aiFeature.exportChat();
        break;
      case 'clear-ai-chat':
        aiFeature.clearChat();
        break;
      case 'open-kb':
        if (view === 'knowledge') {
          knowledgeFeature.loadKb(element.dataset.kb).catch((e) => handleLoadError(e));
        } else {
          knowledgeFeature.openDetail(element.dataset.kb, element.dataset.name);
        }
        break;
      case 'delete-kb':
        knowledgeFeature.deleteBase(element.dataset.kb, element.dataset.name);
        break;
      case 'kb-folder-open':
        knowledgeFeature.openFolder(element.dataset.folder);
        break;
      case 'kb-folder-create':
        knowledgeFeature.createFolder();
        break;
      case 'kb-folder-rename':
        knowledgeFeature.renameFolder(element.dataset.folder, element.dataset.name);
        break;
      case 'kb-folder-delete':
        knowledgeFeature.deleteFolder(element.dataset.folder, element.dataset.name);
        break;
      case 'kb-doc-move':
        knowledgeFeature.openDocMove(element.dataset.kb, element.dataset.doc, element.dataset.name);
        break;
      case 'kb-doc-delete':
        knowledgeFeature.deleteDocument(element.dataset.kb, element.dataset.doc);
        break;
      case 'kb-doc-reindex':
        knowledgeFeature.reindexDocument(element.dataset.kb, element.dataset.doc);
        break;
      case 'kb-doc-chunks':
        knowledgeFeature.openChunks(element.dataset.kb, element.dataset.doc);
        break;
      case 'kb-doc-versions':
        knowledgeFeature.openVersions(element.dataset.kb, element.dataset.doc, element.dataset.name);
        break;
      case 'restore-kb-version':
        knowledgeFeature.restoreVersion(element.dataset.kb, element.dataset.doc, Number(element.dataset.version));
        break;
      case 'open-kb-acl':
        knowledgeFeature.openAcl(element.dataset.kb, element.dataset.name);
        break;
      case 'revoke-kb-acl':
        knowledgeFeature.revokeAcl(element.dataset.kb, element.dataset.user);
        break;
      case 'open-kb-usage':
        knowledgeFeature.openUsage();
        break;
      case 'edit-profile':
        settingsFeature.editProfile();
        break;
      case 'edit-avatar':
        settingsFeature.editAvatar();
        break;
      case 'reset-demo':
        settingsFeature.resetDemo();
        break;
      case 'logout':
        logout();
        break;
      case 'reconnect':
        if (WsClientExists()) {
          wsClient.reconnect();
          showToast('正在重新连接…');
        } else {
          connectWs();
        }
        break;
      case 'download-image':
        downloadImage(element.dataset.url);
        break;
      case 'modal-close':
        closeModal();
        break;
      case 'login-tab':
        setLoginMode(element.dataset.tab);
        break;
      default:
        break;
    }
  }

  function WsClientExists() {
    return Boolean(wsClient);
  }

  function setLoginMode(mode) {
    loginMode = mode === 'register' ? 'register' : 'login';
    $$('.login-tabs .tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.tab === loginMode);
    });
    const isRegister = loginMode === 'register';
    $('#nickLabel').classList.toggle('hidden', !isRegister);
    $('#loginNick').classList.toggle('hidden', !isRegister);
    $('#loginBtn').textContent = isRegister ? '注册并进入' : '进入 HelloChat';
  }

  function handleSubmit(event) {
    const form = event.target;
    if (!form || !form.id) return;
    event.preventDefault();

    if (form.id === 'loginForm') {
      handleLoginSubmit();
      return;
    }
    if (form.id === 'addFriendForm') {
      const keyword = new FormData(form).get('keyword').toString().trim();
      if (keyword) contactsFeature.searchUsers(keyword);
      return;
    }
    if (form.id === 'redPacketForm') {
      submitRedPacket(form);
      return;
    }
    if (form.id === 'createGroupForm') {
      groupsFeature.submitCreate(form);
      return;
    }
    if (form.id === 'addGroupMembersForm') {
      groupsFeature.submitAddMembers(form);
      return;
    }
    if (form.id === 'momentForm') {
      momentsFeature.publish();
      return;
    }
    if (form.id === 'momentSearchForm') {
      momentsFeature.searchFromForm(form);
      return;
    }
    if (form.id === 'friendTagsForm') {
      contactsFeature.submitTags(form);
      return;
    }
    if (form.id === 'kbCreateForm') {
      knowledgeFeature.createBase(form);
      return;
    }
    if (form.id === 'kbUploadForm') {
      knowledgeFeature.submitUpload(form);
      return;
    }
    if (form.id === 'kbSearchForm') {
      knowledgeFeature.submitSearch(form);
      return;
    }
    if (form.id === 'kbScopeForm') {
      aiFeature.saveScope(form);
      return;
    }
    if (form.id === 'kbMoveDocForm') {
      knowledgeFeature.submitMove(form);
      return;
    }
    if (form.id === 'kbVersionForm') {
      knowledgeFeature.submitVersion(form);
      return;
    }
    if (form.id === 'kbAclForm') {
      knowledgeFeature.grantAcl(form);
      return;
    }
    if (form.id.startsWith('commentForm_')) {
      momentsFeature.submitComment(form);
    }
  }

  function handleInput(event) {
    const element = event.target;
    if (!element || !element.id) return;
    if (element.id === 'listSearch') {
      listQuery = element.value.trim().toLowerCase();
      renderListContent();
      return;
    }
    if (element.id === 'momentInput') {
      momentsFeature.setDraft(element.value);
      return;
    }
    if (element.id === 'msgInput' || element.id === 'aiInput') {
      element.style.height = 'auto';
      element.style.height = Math.min(element.scrollHeight, 120) + 'px';
    }
  }

  function handleChange(event) {
    const element = event.target;
    if (element && element.id === 'knowledgeKbSelect') {
      knowledgeFeature.loadKb(element.value).catch((e) => handleLoadError(e));
      return;
    }
    if (element && element.id === 'momentImageInput') {
      momentsFeature.uploadImages(element);
      return;
    }
    if (element && element.id === 'momentVisibility') {
      momentsFeature.setVisibility(element.value);
      const audience = $('#momentPartialAudience');
      if (audience) audience.classList.toggle('hidden', element.value !== 'PARTIAL');
      return;
    }
    if (element && element.name === 'momentAudience') {
      momentsFeature.toggleAudience(element.value, element.checked);
    }
  }

  function handleKeydown(event) {
    if (event.target && event.target.id === 'msgInput') {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendCurrentMessage();
      }
    }
    if (event.target && event.target.id === 'aiInput') {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        aiFeature.send();
      }
    }
    if (event.key === 'Escape') {
      if ($('#msgActionPop')) {
        closeMessageActions();
      } else if (!$('#modalRoot').classList.contains('hidden')) {
        closeModal();
      } else if (messageSelection.active) {
        closeMessageSelection();
      }
      if (callFeature.isOpen()) callFeature.close();
    }
  }

  const aiFeature = createAiFeature({
    render,
    renderMain,
    renderListContent,
    handleLoadError,
    closeModal,
    isActiveView: () => view === 'ai',
    setMobileContentOpen: (open) => { mobileContentOpen = open; },
    getListQuery: () => listQuery,
    enterNewConversationView: () => {
      view = 'ai';
      mobileContentOpen = true;
      listQuery = '';
    },
    getMe: () => state.me
  });

  const knowledgeFeature = createKnowledgeFeature({
    render,
    renderMain,
    handleLoadError,
    isActiveView: () => view === 'knowledge',
    enterKnowledgeView: () => { view = 'knowledge'; },
    getMe: () => state.me
  });

  const momentsFeature = createMomentsFeature({
    render,
    handleLoadError,
    isActiveView: () => view === 'moments',
    getMe: () => state.me,
    getFriends: () => state.contacts.friends
  });

  const notificationFeature = createNotificationFeature({
    updateBadges,
    refreshContacts,
    refreshConversations,
    softRender,
    activeChat,
    loadGroupDetail,
    render,
    renderListContent,
    isContactsView: () => view === 'contacts',
    handleLoadError
  });

  const groupsFeature = createGroupsFeature({
    state,
    groupCache,
    activeChat,
    openChat,
    render,
    renderDetail,
    renderListContent,
    refreshConversations,
    refreshContacts,
    applyGroupDetailToChat,
    removeChatLocally,
    closeModal,
    handleLoadError,
    setDetailOpen: (open) => { detailOpen = open; }
  });

  const contactsFeature = createContactsFeature({
    state,
    getSelectedContactId: () => selectedContactId,
    setSelectedContactId: (id) => { selectedContactId = id; },
    presenceLabel,
    openChat,
    render,
    refreshContacts,
    refreshConversations,
    closeModal,
    handleLoadError,
    isSettingsView: () => view === 'settings'
  });

  const sessionFeature = createSessionFeature({
    isLoggedIn: () => state.loggedIn,
    getWsClient: () => wsClient,
    closeSession
  });

  const settingsFeature = createSettingsFeature({
    state,
    local,
    saveLocal,
    server,
    applyMe,
    render,
    refreshConversations,
    handleLoadError,
    walletText,
    connectionLabel
  });

  const navigationFeature = createNavigationFeature({
    capture: captureNavigationSnapshot,
    restore: restoreNavigationSnapshot,
    hasOverlay: hasTransientOverlay,
    closeOverlays: closeTransientOverlays,
    confirmExit: () => window.confirm('确定退出登录吗？'),
    onExit: () => {
      navigationFeature.stop();
      logout();
    },
    isReady: () => state.loggedIn,
    isTopLevelView,
    backFromContent
  });

  /* ---------------- 初始化 ---------------- */
  document.addEventListener('click', handleClick);
  document.addEventListener('pointerdown', handleMessageActionPointerDown, { passive: true });
  document.addEventListener('dblclick', handleMessageDoubleClick, true);
  document.addEventListener('contextmenu', handleMessageContextMenu, true);
  document.addEventListener('dragstart', handleMessageDragStart, true);
  document.addEventListener('selectstart', handleMessageSelectStart, true);
  document.addEventListener('submit', handleSubmit);
  document.addEventListener('input', handleInput);
  document.addEventListener('change', handleChange);
  document.addEventListener('keydown', handleKeydown);
  window.addEventListener('resize', handleMessageActionViewportChange);
  window.addEventListener('scroll', handleMessageActionViewportChange, true);
  ['click', 'keydown', 'input', 'touchstart', 'mousemove'].forEach((eventName) => {
    document.addEventListener(eventName, sessionFeature.markActivity, { passive: true });
  });
  window.addEventListener('scroll', sessionFeature.markActivity, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      sessionFeature.markActivity();
      sessionFeature.revalidateSession();
      if (state.loggedIn && wsClient && !wsClient.isOnline()) wsClient.reconnect();
      pingPresence();
    }
  });
  window.addEventListener('online', () => {
    if (state.loggedIn && wsClient && !wsClient.isOnline()) wsClient.reconnect();
    pingPresence();
  });
  window.addEventListener('storage', (event) => {
    if (event.key && event.key.indexOf('hellochat_auth_v1') !== 0) return;
    const hasSession = window.HCApi.syncFromStorage();
    if (!hasSession && state.loggedIn) {
      closeSession('登录状态已在其他窗口退出', false);
      return;
    }
    if (hasSession && state.loggedIn) {
      sessionFeature.scheduleTokenRefresh();
      if (wsClient) wsClient.reconnect();
    }
  });

  restoreLoginDraft();
  groupsFeature.captureInviteCode();
  applyTheme();
  if (window.HCApi.hasSession()) {
    navigationFeature.start();
    restoreSession();
    render();
  } else {
    render();
  }
})();
