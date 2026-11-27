/* =========================================================
   HelloChat Web 客户端（M1）
   - 认证 / 会话 / 好友 / 黑名单 / 单聊：真实后端
   - 实时消息：WebSocket + ACK / DELIVERED / READ + 断线重连
   - AI 助手、朋友圈、红包、通话：本地演示（后续里程碑接入）
   ========================================================= */
(() => {
  'use strict';

  /* ---------------- 基础工具 ---------------- */
  const $ = (sel, parent = document) => parent.querySelector(sel);
  const $$ = (sel, parent = document) => Array.from(parent.querySelectorAll(sel));
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const uid = (prefix = 'id') => prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const timeNow = () => {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  };
  const grad = (a, b) => 'linear-gradient(135deg,' + a + ',' + b + ')';

  const GRADS = [
    grad('#5b8cff', '#8b5cf6'), grad('#f59e0b', '#f97316'), grad('#10b981', '#059669'),
    grad('#fb7185', '#f43f5e'), grad('#0ea5e9', '#6366f1'), grad('#8b5cf6', '#d946ef'),
    grad('#14b8a6', '#0ea5e9'), grad('#f43f5e', '#fb7185'), grad('#64748b', '#334155')
  ];
  const IMG_GRADS = [
    grad('#0ea5e9', '#6366f1'), grad('#f59e0b', '#ec4899'), grad('#10b981', '#0ea5e9'),
    grad('#8b5cf6', '#d946ef'), grad('#f43f5e', '#fb7185')
  ];
  const EMOJIS = [
    '😀', '😄', '😁', '😆', '😊', '😋', '😎', '😍',
    '🤔', '😅', '😂', '🥹', '😭', '😡', '👍', '👏',
    '🙏', '💪', '🎉', '❤️', '💡', '🔥', '✨', '🍜',
    '🍰', '☕', '🐳', '🤖', '🧧', '🚀', '🌙', '☀️'
  ];
  const ME_COLOR = grad('#5b8cff', '#8b5cf6');
  const LOCAL_KEY = 'hellochat_local_v1';
  const configuredIdleMs = Number(window.HC_SESSION_IDLE_MS);
  const SESSION_IDLE_MS = configuredIdleMs >= 1000 ? configuredIdleMs : 30 * 60 * 1000;
  const ACTIVITY_THROTTLE_MS = Math.min(5000, Math.max(100, Math.floor(SESSION_IDLE_MS / 4)));
  const SESSION_CHECK_INTERVAL_MS = Math.max(250, Math.min(30000, Math.floor(SESSION_IDLE_MS / 4)));

  function firstChar(name) {
    const text = String(name || '').trim();
    return text ? text.slice(0, 1) : '?';
  }

  function colorFor(key) {
    const text = String(key || '');
    let hash = 0;
    for (let i = 0; i < text.length; i += 1) {
      hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    }
    return GRADS[hash % GRADS.length];
  }

  function parseServerTime(value) {
    if (!value) return null;
    const raw = String(value).trim();
    const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
    // 兼容后端 LocalDateTime（无时区，按本地时间）和带 Z/偏移量的 ISO 时间
    const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
    const date = new Date(hasZone ? normalized : normalized.slice(0, 19));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function formatTime(value) {
    const date = parseServerTime(value);
    if (!date) return value || '';
    const now = new Date();
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    if (date.toDateString() === now.toDateString()) return hh + ':' + mm;
    return (date.getMonth() + 1) + '-' + date.getDate() + ' ' + hh + ':' + mm;
  }

  function formatListTime(value) {
    const date = parseServerTime(value);
    if (!date) return value || '';
    const now = new Date();
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    if (date.toDateString() === now.toDateString()) return hh + ':' + mm;
    return (date.getMonth() + 1) + '-' + date.getDate();
  }

  function formatBytes(value) {
    const bytes = Number(value);
    if (!bytes || bytes < 0) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  }

  /* ---------------- 本地演示数据 ---------------- */
  function defaultAiMessages() {
    return [{
      id: 'ai_welcome', self: false, type: 'text', time: '10:02',
      text: '你好，我是 HelloChat AI 助手 👋\n我可以检索知识库、调用工具、使用 skills，并记住我们的对话。\n试试问我：「红包怎么防止超发？」'
    }];
  }

  function defaultMoments() {
    return [
      {
        id: 'mo1', author: { name: '林小雨', emoji: '林', color: grad('#f59e0b', '#f97316') }, time: '10 分钟前',
        text: '周末去了趟美术馆，光影和配色都太美了 ✨',
        images: [{ grad: grad('#f59e0b', '#ec4899'), emoji: '🎨' }, { grad: grad('#0ea5e9', '#8b5cf6'), emoji: '🖼️' }],
        likes: ['小北', '陈子昂'], liked: true,
        comments: [{ name: '陈子昂', text: '下次带我一个' }, { name: '林小雨', text: '好呀~' }]
      },
      {
        id: 'mo2', author: { name: '陈子昂', emoji: '陈', color: grad('#8b5cf6', '#d946ef') }, time: '1 小时前',
        text: 'Kafka 的 rebalance 又给我上了一课：消费者组扩容时，分区再平衡期间一定要处理好幂等。',
        images: [], likes: ['林小雨'], liked: false, comments: []
      },
      {
        id: 'mo3', author: { name: '王教授', emoji: '王', color: grad('#64748b', '#334155') }, time: '昨天',
        text: '推荐一本分布式系统的经典：《Designing Data-Intensive Applications》，第三章讲存储引擎的部分值得反复读。',
        images: [{ grad: grad('#334155', '#0f172a'), emoji: '📚' }],
        likes: ['小北', '林小雨'], liked: true,
        comments: [{ name: '小北', text: '已加入书单 📖' }]
      }
    ];
  }

  function defaultLocal() {
    return {
      theme: 'light',
      aiMessages: defaultAiMessages(),
      moments: defaultMoments(),
      meEmoji: '🐳',
      notifications: true
    };
  }

  function loadLocal() {
    const fallback = defaultLocal();
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return {
        theme: parsed.theme === 'dark' ? 'dark' : 'light',
        aiMessages: Array.isArray(parsed.aiMessages) && parsed.aiMessages.length ? parsed.aiMessages : fallback.aiMessages,
        moments: Array.isArray(parsed.moments) && parsed.moments.length ? parsed.moments : fallback.moments,
        meEmoji: parsed.meEmoji || fallback.meEmoji,
        notifications: parsed.notifications !== false
      };
    } catch (e) {
      return fallback;
    }
  }

  let local = loadLocal();

  const DELETED_MESSAGES_KEY = 'hellochat_deleted_messages_v1';
  let deletedMessages = loadDeletedMessages();

  function loadDeletedMessages() {
    try {
      const parsed = JSON.parse(localStorage.getItem(DELETED_MESSAGES_KEY) || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function saveDeletedMessages() {
    try {
      localStorage.setItem(DELETED_MESSAGES_KEY, JSON.stringify(deletedMessages));
    } catch (e) { /* ignore */ }
  }

  function messageStorageBucket(chat) {
    const conversation = chat.serverId || chat.id || 'unknown';
    return String((state.me && state.me.id) || 'anon') + ':' + conversation;
  }

  function messageKey(message) {
    if (!message) return '';
    return String(message.serverMsgId || message.id || '');
  }

  function isMessageDeleted(chat, message) {
    const bucket = deletedMessages[messageStorageBucket(chat)];
    return Boolean(bucket && bucket.includes(messageKey(message)));
  }

  function filterDeletedMessages(chat, messages) {
    return (messages || []).filter((message) => !isMessageDeleted(chat, message));
  }

  function markMessageDeleted(chat, message) {
    const key = messageKey(message);
    if (!key) return;
    const bucketKey = messageStorageBucket(chat);
    const bucket = Array.isArray(deletedMessages[bucketKey])
      ? deletedMessages[bucketKey] : [];
    if (!bucket.includes(key)) {
      bucket.push(key);
      if (bucket.length > 2000) bucket.splice(0, bucket.length - 2000);
      deletedMessages[bucketKey] = bucket;
      saveDeletedMessages();
    }
  }

  function saveLocal() {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify({
        theme: local.theme,
        aiMessages: local.aiMessages,
        moments: local.moments,
        meEmoji: local.meEmoji,
        notifications: local.notifications
      }));
    } catch (e) { /* ignore */ }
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
    moments: [],
    wallet: { balanceCents: 0, loaded: false },
    activeChat: null,
    settings: { notifications: local.notifications !== false }
  };

  const server = { me: null, conversations: [], friends: [], requests: [], blacklist: [], groups: [] };
  const messageCache = new Map();
  const historyCursors = new Map();
  const groupCache = new Map();
  const loadingConversations = new Set();
  let notifyUnread = 0;
  let notifications = [];

  let view = 'chats';
  let listQuery = '';
  let selectedContactId = null;
  let detailOpen = false;
  let mobileContentOpen = false;
  let kbPollTimer = null;
  let kbCurrent = null;
  let kbDocStatuses = new Map();
  let kbCache = new Map();
  let kbGroups = [];
  let kbFolderTree = [];
  let kbSelectedFolderId = null;
  let kbDocuments = [];
  let personalKbs = [];
  let knowledgeKbId = null;
  let knowledgeLoading = false;
  let knowledgeError = '';
  let aiScope = null;
  let aiScopeLoading = false;
  let aiConversations = [];
  let aiConversationId = null;
  let aiMessages = [];
  let aiConversationsLoading = false;
  let aiMessagesLoading = false;
  let aiSending = false;
  let aiRegenerating = false;
  let aiStreamController = null;
  let aiHasEarlier = false;
  let aiLoadingEarlier = false;
  let loginMode = 'login';
  let emojiOpen = false;
  let momentDraft = '';
  let momentImageUrls = [];
  let momentUploading = false;
  let momentVisibility = 'FRIENDS';
  let momentAudienceIds = new Set();
  let momentSearchQuery = '';
  let momentSearchResults = [];
  let momentSearchActive = false;
  let callTimer = null;
  let callTimeout = null;
  let wsClient = null;
  let wsStatus = 'offline';
  let wsEverConnected = false;
  let momentsLoaded = false;
  let momentsLoadError = '';
  let pendingInviteCode = '';
  let momentsCursor = null;
  let lastActivityAt = Date.now();
  let lastActivityWriteAt = 0;
  let idleTimer = null;
  let tokenRefreshTimer = null;
  let lastRevalidateAt = 0;
  let sessionClosing = false;
  const messageSelection = { active: false, chatId: null, keys: new Set() };
  let messageLongPressState = null;
  let suppressMessageClickUntil = 0;

  /* ---------------- 会话生命周期 ---------------- */
  function markActivity() {
    if (!state.loggedIn) return;
    const now = Date.now();
    if (now - lastActivityWriteAt < ACTIVITY_THROTTLE_MS) return;
    lastActivityWriteAt = now;
    lastActivityAt = now;
  }

  function startSessionWatchers() {
    stopSessionWatchers();
    lastActivityAt = Date.now();
    lastActivityWriteAt = 0;
    lastRevalidateAt = 0;
    sessionClosing = false;
    idleTimer = setInterval(checkIdle, SESSION_CHECK_INTERVAL_MS);
    scheduleTokenRefresh();
  }

  function stopSessionWatchers() {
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
    if (!state.loggedIn) return;
    if (Date.now() - lastActivityAt >= SESSION_IDLE_MS) {
      closeSession('长时间未操作，已自动退出', true);
    }
  }

  function scheduleTokenRefresh() {
    if (tokenRefreshTimer) {
      clearTimeout(tokenRefreshTimer);
      tokenRefreshTimer = null;
    }
    if (!state.loggedIn) return;
    const expiresAt = window.HCApi.getExpiresAt();
    if (!expiresAt) return;
    const delay = Math.max(5000, expiresAt - Date.now() - 60000);
    tokenRefreshTimer = setTimeout(async () => {
      if (!state.loggedIn) return;
      try {
        await window.HCApi.ensureToken();
        if (wsClient) wsClient.reconnect();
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
    if (!state.loggedIn || sessionClosing) return;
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

  function closeSession(message, revokeOnServer) {
    if (sessionClosing || !state.loggedIn) return;
    sessionClosing = true;
    stopSessionWatchers();
    const finish = () => {
      resetClientSession();
      toast(message);
      sessionClosing = false;
    };
    if (revokeOnServer) {
      window.HCApi.logout().finally(finish);
    } else {
      window.HCApi.clear();
      finish();
    }
  }

  function resetClientSession() {
    if (wsClient) wsClient.close();
    wsClient = null;
    wsStatus = 'offline';
    wsEverConnected = false;
    messageCache.clear();
    historyCursors.clear();
    groupCache.clear();
    stopPresencePolling();
    resetMessageSelection();
    notifyUnread = 0;
    notifications = [];
    momentsLoaded = false;
    momentsCursor = null;
    momentDraft = '';
    momentImageUrls = [];
    momentUploading = false;
    momentVisibility = 'FRIENDS';
    momentAudienceIds = new Set();
    momentSearchActive = false;
    momentSearchResults = [];
    momentSearchQuery = '';
    mobileContentOpen = false;
    aiScope = null;
    aiScopeLoading = false;
    aiConversations = [];
    aiConversationId = null;
    aiMessages = [];
    aiConversationsLoading = false;
    aiMessagesLoading = false;
    aiSending = false;
    aiRegenerating = false;
    aiHasEarlier = false;
    aiLoadingEarlier = false;
    if (aiStreamController) {
      aiStreamController.abort();
      aiStreamController = null;
    }
    kbFolderTree = [];
    kbSelectedFolderId = null;
    personalKbs = [];
    knowledgeKbId = null;
    knowledgeLoading = false;
    knowledgeError = '';
    state.loggedIn = false;
    state.chats = [];
    state.moments = [];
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
  function buildAiChat() {
    return {
      id: 'c_ai', type: 'ai', name: 'HelloChat AI', emoji: '🤖',
      color: grad('#0ea5e9', '#6366f1'), online: true, unread: 0,
      lastTime: '在线', messages: local.aiMessages, server: false
    };
  }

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

  function mapMoment(moment) {
    const author = moment.author || {};
    const authorName = author.nickname || author.username || '用户';
    return {
      id: String(moment.id),
      author: {
        id: String(author.id || ''),
        name: authorName,
        username: author.username || '',
        emoji: firstChar(authorName),
        color: colorFor(author.id || authorName)
      },
      text: moment.content || '',
      images: (moment.images || []).map((url) => ({ url })),
      visibility: moment.visibility || 'FRIENDS',
      time: formatListTime(moment.createdAt),
      likes: moment.likeUserNames || [],
      liked: Boolean(moment.likedByMe),
      likeCount: Number(moment.likeCount || 0),
      comments: (moment.comments || []).map((comment) => {
        const commentAuthor = comment.author || {};
        return {
          id: String(comment.id),
          userId: String(commentAuthor.id || ''),
          name: commentAuthor.nickname || commentAuthor.username || '用户',
          text: comment.content || '',
          parentId: comment.parentId == null ? '' : String(comment.parentId),
          replyToUserId: comment.replyToUserId == null ? '' : String(comment.replyToUserId),
          replyToName: comment.replyToName || ''
        };
      })
    };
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
      toast('请输入有效金额');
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
      toast('充值成功，余额 ' + walletText());
    } catch (e) {
      toast(e.message || '充值失败');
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

  async function refreshMoments(append = false) {
    try {
      const cursorPart = append && momentsCursor ? '&beforeId=' + encodeURIComponent(momentsCursor) : '';
      const data = await window.HCApi.request('/moments/feed?limit=20' + cursorPart);
      const mapped = (data.moments || []).map(mapMoment);
      state.moments = append ? state.moments.concat(mapped) : mapped;
      momentsCursor = data.nextBeforeId == null ? null : String(data.nextBeforeId);
      momentsLoaded = true;
      momentsLoadError = '';
      if (view === 'moments') render();
    } catch (e) {
      momentsLoaded = true;
      momentsLoadError = e.message || '请稍后重试';
      if (view === 'moments') render();
      handleLoadError(e);
    }
  }

  async function refreshNotificationCount() {
    try {
      const data = await window.HCApi.request('/notifications/unread-count');
      notifyUnread = Number((data && data.count) || 0);
      updateBadges();
    } catch (e) { /* ignore */ }
  }

  async function openNotifications() {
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
      openModal('<h3>通知</h3>' + rows +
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
    toast(message);
    notifyUnread += 1;
    updateBadges();
    if (frame.notifyType === 'FRIEND_REQUEST' || frame.notifyType === 'FRIEND_ACCEPTED') {
      refreshContacts()
        .then(() => { if (view === 'contacts') render(); else renderListContent(); })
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
    if (error && error.message) toast(error.message);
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
        if (recovered) toast('实时连接已恢复');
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
        handleNotify(frame);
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
    toast(frame.message || '消息发送失败');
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
    state.moments = [];
    momentsLoaded = false;
    momentsCursor = null;
    momentDraft = '';
    momentImageUrls = [];
    momentUploading = false;
    state.wallet = { balanceCents: 0, loaded: false };
    state.loggedIn = true;
    mobileContentOpen = false;
    startSessionWatchers();
    // AI 历史按用户从后端加载，避免同一浏览器切换账号时看到上一个账号的对话
    local.aiMessages = defaultAiMessages();
    saveLocal();
    rebuildChats();
    render();
    handlePendingInvite().catch(() => {});
    refreshWallet().catch(() => {});
    connectWs();
    startPresencePolling();
    refreshNotificationCount().catch(() => {});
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
        toast('无法连接服务器：' + e.message);
      }
      render();
    }
  }

  async function handleLoginSubmit() {
    const account = $('#loginAccount').value.trim();
    const password = $('#loginPassword').value.trim();
    const nickname = $('#loginNick').value.trim();
    if (!account || !password) {
      toast('请输入账号和密码');
      return;
    }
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
      toast('欢迎回来，' + state.me.name + '！');
    } catch (e) {
      toast(e.message || '登录失败');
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
    applyTheme();
    $('#loginScreen').classList.toggle('hidden', state.loggedIn);
    $('#app').classList.toggle('hidden', !state.loggedIn);
    if (!state.loggedIn) return;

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
    if (emojiOpen) showEmojiPop(); else hideEmojiPop();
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
    setDot('notifyDot', notifyUnread);

    document.title = chatUnread
      ? '(' + chatUnread + ') HelloChat · 智能即时通讯'
      : 'HelloChat · 智能即时通讯';
  }

  /* ---------------- 渲染：列表 ---------------- */
  function renderListPanel() {
    if (view === 'moments' || view === 'settings' || view === 'knowledge') return;
    if (view === 'ai') {
      renderAiListPanel();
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

  function renderAiListPanel() {
    $('#listTitle').textContent = 'AI 对话';
    $('#listSub').textContent = '每个会话独立记忆和知识库范围';
    const input = $('#listSearch');
    input.placeholder = '搜索 AI 对话';
    input.value = listQuery;
    $('#listAction').innerHTML = '<svg><use href="#i-plus"/></svg><span>新对话</span>';
    $('#listAction').title = '新建 AI 对话';
    renderAiConversationList();
  }

  function renderAiConversationList() {
    const box = $('#listContent');
    if (!box) return;
    if (aiConversationsLoading) {
      box.innerHTML = '<div class="ai-list-loading"><span class="kb-spinner"></span>加载对话…</div>';
      return;
    }
    const query = listQuery.toLowerCase();
    const conversations = aiConversations.filter((item) =>
      !query || String(item.title || '').toLowerCase().includes(query)
        || String(item.preview || '').toLowerCase().includes(query));
    if (!conversations.length) {
      box.innerHTML = '<div class="empty" style="padding:24px 14px">' +
        '<div class="empty-icon">✨</div>' +
        (query ? '没有匹配的对话' : '还没有 AI 对话') +
        (query ? '' : '<div style="margin-top:12px">' +
          '<button class="btn-soft" data-action="new-ai-conversation">开始新对话</button></div>') +
        '</div>';
      return;
    }
    box.innerHTML = conversations.map((item) => {
      const active = String(item.id) === String(aiConversationId);
      return '<div class="chat-item ai-conv-item' + (active ? ' active' : '') + '" ' +
          'data-action="open-ai-conversation" data-conv="' + esc(item.id) + '">' +
          '<div class="ai-conv-icon">✦</div>' +
          '<div class="chat-main">' +
            '<div class="chat-row"><span class="chat-name">' + esc(item.title || '新对话') + '</span>' +
              '<span class="chat-time">' +
                esc(formatListTime(item.lastMessageAt || item.createdAt)) + '</span></div>' +
            '<div class="chat-row"><span class="chat-preview">' +
              esc(item.preview || '开始新的对话') + '</span></div>' +
          '</div>' +
          '<button class="ai-conv-more" type="button" data-action="ai-conv-menu" ' +
            'data-conv="' + esc(item.id) + '" title="会话操作">⋯</button>' +
        '</div>';
    }).join('');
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
      renderAiConversationList();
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
      main.innerHTML = contactsViewHtml();
    } else if (view === 'moments') {
      main.innerHTML = momentsViewHtml();
      const input = $('#momentInput');
      if (input) input.value = momentDraft;
    } else if (view === 'settings') {
      main.innerHTML = settingsViewHtml();
    } else if (view === 'knowledge') {
      main.innerHTML = knowledgeViewHtml();
    } else if (view === 'ai') {
      main.innerHTML = aiViewHtml();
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
        '<button type="button" class="btn-soft danger" data-action="select-delete"' +
          (selectedCount ? '' : ' disabled') + '>删除</button>' +
      '</div>' +
      '<div class="composer">' +
        (chat.type === 'ai' ? aiScopeRowHtml() : '') +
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

  function aiScopeLabel() {
    if (!aiConversationId) return '知识库：未选择';
    if (!aiScope) return '知识库：加载中…';
    const items = aiScope.items || [];
    if (!items.length) return '知识库：不使用';
    if (aiScope.defaultScope) return '知识库：默认范围';
    if (items.length === 1) {
      const item = items[0];
      if (item.wholeKb) return '知识库：' + (item.kbName || ('知识库 ' + item.kbId));
      const folder = (item.folders || [])[0];
      if (folder) return '知识库：' + (folder.path || folder.name);
      return '知识库：' + (item.kbName || '未选择');
    }
    return '知识库：' + items.length + ' 个';
  }

  function aiScopeRowHtml() {
    const label = aiScopeLabel();
    return '<div class="ai-scope-row">' +
      '<button type="button" class="ai-scope-chip" data-action="open-kb-scope" title="选择本次检索范围">' +
        '<svg><use href="#i-book"/></svg>' +
        '<span class="ai-scope-label">' + esc(label) + '</span>' +
        '<span class="ai-scope-edit">切换</span>' +
      '</button>' +
      (aiScope && !aiScope.defaultScope
        ? '<button type="button" class="ai-scope-reset" data-action="reset-kb-scope">恢复默认</button>'
        : '') +
      (aiScope && aiScope.defaultScope
        ? '<span class="ai-scope-badge">默认</span>' : '') +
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

  function citationHtml(citations) {
    if (!citations || !citations.length) return '';
    return '<div class="ai-citations"><div class="ai-citations-title">参考资料</div>' +
      citations.map((citation, index) => {
        const location = captureCitationLocation(citation);
        const title = (citation.folderPath ? citation.folderPath + ' / ' : '')
          + (citation.title || '知识库');
        return '<div class="ai-citation" role="button" tabindex="0" data-action="toggle-citation" ' +
          'title="' + esc(citation.snippet || '') + '">' +
          '<span class="ai-citation-index">' + (index + 1) + '</span>' +
          '<span class="ai-citation-body">' +
            '<span class="ai-citation-title" title="' + esc(title) + '">' + esc(title) +
            (location ? ' · ' + esc(location) : '') + '</span>' +
            (citation.snippet
              ? '<span class="ai-citation-snippet">' + esc(citation.snippet) + '</span>'
              : '') +
          '</span>' +
        '</div>';
      }).join('') + '</div>';
  }

  function captureCitationLocation(citation) {
    const parts = [];
    if (citation.pageNo != null) parts.push('第 ' + citation.pageNo + ' 页');
    if (citation.sectionTitle) parts.push(citation.sectionTitle);
    return parts.join(' · ');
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
          '<img src="' + esc(message.imageUrl) + '" alt="' + esc(message.label || '图片') + '">' +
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

  function avatarHtml(entity, cls = '', online = false) {
    const color = (entity && entity.color) || GRADS[0];
    const emoji = (entity && entity.emoji) || firstChar(entity && entity.name);
    const presence = entity && entity.presence;
    const isOnline = Boolean(online || presence === 'ONLINE' || presence === 'BUSY');
    const busy = presence === 'BUSY';
    const image = entity && entity.avatarUrl
      ? '<img src="' + esc(entity.avatarUrl) + '" alt="">' : esc(emoji);
    return '<div class="avatar ' + cls + '" style="background:' + color + '">' +
      image + (isOnline ? '<span class="online-dot' + (busy ? ' busy' : '') + '"></span>' : '') +
      '</div>';
  }

  function presenceLabel(presence) {
    if (presence === 'ONLINE') return '在线';
    if (presence === 'BUSY') return '忙碌';
    return '离线';
  }

  function contactsViewHtml() {
    const friend = selectedContactId
      ? state.contacts.friends.find((item) => String(item.id) === String(selectedContactId))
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

  function momentCardHtml(moment) {
    const images = (moment.images && moment.images.length)
      ? '<div class="moment-images cols-' + Math.min(moment.images.length, 3) + '">' +
          moment.images.map((image) => image.url
            ? '<div class="moment-img" data-action="preview-image" data-url="' + esc(image.url) + '">' +
              '<img src="' + esc(image.url) + '" alt=""></div>'
            : '<div class="moment-img" style="background:' + image.grad + '">' + (image.emoji || '🖼️') + '</div>'
          ).join('') +
        '</div>'
      : '';
    const likes = moment.likes.length
      ? '<div class="moment-likes">❤️ ' + moment.likes.map((name) => esc(name)).join('、') + '</div>'
      : '';
    const topComments = moment.comments.filter((comment) => !comment.parentId);
    const repliesFor = (rootId) => moment.comments.filter((comment) => comment.parentId === String(rootId));
    const commentRow = (comment, parentId, isReply) => {
      const replyName = isReply
        ? (comment.replyToName || (moment.comments.find((item) => item.userId === comment.replyToUserId) || {}).name || '')
        : '';
      const canDelete = String(comment.userId) === String(state.me.id)
        || String(moment.author.id) === String(state.me.id);
      return '<div class="moment-comment ' + (isReply ? 'reply' : '') + '">' +
        '<div class="comment-body"><span class="cname">' + esc(comment.name) + '</span>' +
        (replyName ? '<span class="reply-to"> 回复 ' + esc(replyName) + '</span>' : '') +
        '：' + esc(comment.text) + '</div>' +
        '<button class="comment-reply" data-action="reply-comment" data-moment="' + moment.id +
        '" data-parent="' + esc(parentId) + '" data-user="' + esc(comment.userId) +
        '" data-name="' + esc(comment.name) + '">回复</button>' +
        (canDelete ? '<button class="comment-delete" data-action="delete-comment" data-moment="' +
          moment.id + '" data-comment="' + esc(comment.id) + '">删除</button>' : '') +
        '</div>';
    };
    const comments = topComments.length
      ? '<div class="moment-comments">' + topComments.map((comment) => {
          const replies = repliesFor(comment.id);
          return '<div class="comment-thread">' + commentRow(comment, comment.id, false) +
            replies.map((reply) => commentRow(reply, comment.id, true)).join('') + '</div>';
        }).join('') + '</div>'
      : '';
    const commentForm = '<form class="moment-comment-form hidden" id="commentForm_' + moment.id + '">' +
      '<div class="comment-reply-hint hidden" id="replyHint_' + moment.id + '">' +
        '<span class="reply-target"></span>' +
        '<button type="button" data-action="cancel-reply" data-moment="' + moment.id + '">取消</button></div>' +
      '<input name="content" maxlength="500" placeholder="写评论…" autocomplete="off">' +
      '<button type="submit" class="btn-primary sm">发送</button></form>';
    const isMine = String(moment.author.id) === String(state.me.id);
    return '<article class="moment-card">' +
      '<div class="moment-head">' + avatarHtml(moment.author, 'sm') +
        '<div><div class="moment-name">' + esc(moment.author.name) + '</div><div class="moment-time">' + esc(moment.time) + '</div></div></div>' +
      '<div class="moment-text">' + esc(moment.text).replace(/\n/g, '<br>') + '</div>' +
      images +
      '<div class="moment-bar">' +
        '<button class="moment-btn ' + (moment.liked ? 'active' : '') + '" data-action="like-moment" data-moment="' + moment.id + '">❤️ ' + (moment.likes.length || '') + '</button>' +
        '<button class="moment-btn" data-action="comment-moment" data-moment="' + moment.id + '">💬 评论</button>' +
        (isMine
          ? '<button class="moment-btn" data-action="delete-moment" data-moment="' + moment.id + '">删除</button>'
          : '<button class="moment-btn" data-action="report-moment" data-moment="' + moment.id + '">举报</button>') +
      '</div>' + likes + comments + commentForm +
    '</article>';
  }

  function momentsViewHtml() {
    const list = momentSearchActive ? momentSearchResults : state.moments;
    const feed = (!momentSearchActive && !momentsLoaded)
      ? '<div class="empty" style="padding:28px">加载中…</div>'
      : (!momentSearchActive && momentsLoadError)
        ? '<div class="empty" style="padding:36px"><div class="empty-icon">⚠️</div>朋友圈加载失败' +
          '<div style="margin-top:8px;color:var(--muted);font-size:12px">' + esc(momentsLoadError) + '</div>' +
          '<button class="btn-soft" data-action="reload-moments" style="margin-top:12px">重新加载</button></div>'
        : (list.length
            ? list.map(momentCardHtml).join('')
            : '<div class="empty" style="padding:36px"><div class="empty-icon">🌤️</div>' +
              (momentSearchActive ? '没有找到相关动态' : '还没有动态，发布第一条吧') + '</div>');
    const loadMore = !momentSearchActive && momentsCursor
      ? '<div style="text-align:center;padding:12px"><button class="btn-soft" data-action="load-more-moments">加载更多</button></div>'
      : '';
    const imagePreviews = momentImageUrls.length
      ? '<div class="moment-upload-grid">' + momentImageUrls.map((url, index) =>
          '<div class="moment-upload-item"><img src="' + esc(url) + '" alt="">' +
          '<button type="button" data-action="remove-moment-image" data-index="' + index + '">×</button></div>'
        ).join('') + '</div>'
      : '';
    return '<div class="moments-view">' +
      '<header class="chat-head"><div class="who"><div class="who-text"><div class="who-name">朋友圈</div>' +
        '<div class="who-sub">好友动态 · 真实数据</div></div></div>' +
        '<div class="chat-actions"><button class="icon-btn" data-action="scroll-publish" title="发布"><svg><use href="#i-edit"/></svg></button></div></header>' +
      '<div class="moments-scroll"><div class="moments-inner">' +
        '<form class="moment-search-form" id="momentSearchForm">' +
          '<input name="q" maxlength="100" value="' + esc(momentSearchQuery) + '" placeholder="搜索朋友圈内容">' +
          '<button class="btn-soft" type="submit">搜索</button>' +
          (momentSearchActive ? '<button class="btn-soft" type="button" data-action="clear-moment-search">清除</button>' : '') +
        '</form>' +
        '<form class="publish-card" id="momentForm">' + avatarHtml(state.me, 'sm') +
          '<div class="publish-body"><textarea id="momentInput" placeholder="这一刻的想法…"></textarea>' +
            imagePreviews +
            '<div class="publish-actions">' +
              '<label class="btn-soft sm" for="momentImageInput">添加图片</label>' +
              '<input id="momentImageInput" class="hidden" type="file" accept=".jpg,.jpeg,.png,.webp,.gif" multiple>' +
              '<select id="momentVisibility" style="border:1px solid var(--line);background:var(--panel-2);color:var(--text);border-radius:9px;padding:6px 8px;font-size:12px">' +
                '<option value="FRIENDS"' + (momentVisibility === 'FRIENDS' ? ' selected' : '') + '>好友可见</option>' +
                '<option value="PUBLIC"' + (momentVisibility === 'PUBLIC' ? ' selected' : '') + '>公开</option>' +
                '<option value="PRIVATE"' + (momentVisibility === 'PRIVATE' ? ' selected' : '') + '>仅自己</option>' +
                '<option value="PARTIAL"' + (momentVisibility === 'PARTIAL' ? ' selected' : '') + '>部分好友可见</option>' +
              '</select>' +
              '<span class="publish-hint">' + (momentUploading ? '图片上传中…' : '最多 9 张 · 单张 5MB') + '</span>' +
              '<button class="btn-primary sm" type="submit"' + (momentUploading ? ' disabled' : '') + '>发布</button></div>' +
            '<div id="momentPartialAudience" class="moment-audience' +
              (momentVisibility === 'PARTIAL' ? '' : ' hidden') + '">' +
              (state.contacts.friends.length ? state.contacts.friends.map((friend) =>
                '<label class="check-row"><input type="checkbox" name="momentAudience" value="' +
                  friend.id + '"' + (momentAudienceIds.has(String(friend.id)) ? ' checked' : '') +
                  '><span class="name">' + esc(friend.name) + '</span></label>').join('')
                : '<div class="kb-hint">还没有好友，无法选择部分可见</div>') +
            '</div></div>' +
        '</form>' +
        feed + loadMore +
      '</div></div></div>';
  }

  /* ---------------- AI 知识库管理 ---------------- */
  const KB_STATUS_LABELS = {
    PENDING: '等待处理',
    PROCESSING: '处理中',
    READY: '可用',
    FAILED: '处理失败'
  };

  function kbStatusTag(status) {
    const label = KB_STATUS_LABELS[status] || status;
    const cls = status === 'READY' ? '' : status === 'FAILED' ? 'red' : 'gray';
    return '<span class="tag ' + cls + '">' + esc(label) + '</span>';
  }

  function kbScopeLabel(kb) {
    if (kb.scope === 'PERSONAL') return '个人';
    if (kb.scope === 'GROUP') return '群 · ' + (kb.groupName || ('#' + kb.groupId));
    return kb.visibility === 'PRIVATE' ? '全局 · 私有' : '全局 · 公开';
  }

  function kbScopeShort(scope) {
    if (scope === 'PERSONAL') return '个人';
    if (scope === 'GROUP') return '群';
    return '全局';
  }

  function currentScopeValue() {
    if (!aiScope || aiScope.defaultScope) return 'default';
    const item = (aiScope.items || [])[0];
    if (!item) return 'none';
    if (item.wholeKb) return 'kb:' + item.kbId;
    const folder = (item.folders || [])[0];
    return folder ? 'folder:' + item.kbId + ':' + folder.id : 'none';
  }

  function scopeFolderRadios(folders, kbId, selectedValue, depth) {
    return (folders || []).map((folder) => {
      const value = 'folder:' + kbId + ':' + folder.id;
      return '<label class="kb-scope-folder kb-scope-choice" style="padding-left:' +
          (20 + depth * 16) + 'px">' +
          '<input type="radio" name="kbScopeChoice" value="' + value + '"' +
            (selectedValue === value ? ' checked' : '') + '>' +
          '<span class="kb-scope-folder-name">' + esc(folder.name) + '</span>' +
          '<span class="kb-scope-count">' + Number(folder.documentCount || 0) + '</span>' +
        '</label>' +
        scopeFolderRadios(folder.children || [], kbId, selectedValue, depth + 1);
    }).join('');
  }

  function kbScopeGroupHtml(kb, selectedValue, showKbName) {
    const kbValue = 'kb:' + kb.kbId;
    const hasFolders = (kb.folders || []).length > 0;
    return '<div class="kb-scope-group">' +
        '<label class="kb-scope-kb-row kb-scope-choice">' +
          '<input type="radio" name="kbScopeChoice" value="' + kbValue + '"' +
            (selectedValue === kbValue ? ' checked' : '') + '>' +
          '<span class="kb-scope-kb-name">' +
            esc(showKbName ? kb.kbName : '整个知识库') + '</span>' +
          '<span class="tag gray">' + esc(kbScopeShort(kb.scope)) + '</span>' +
          '<span class="kb-scope-kb-hint">' + (hasFolders ? '包含全部文件夹' : '') + '</span>' +
        '</label>' +
        (hasFolders
          ? '<div class="kb-scope-folders">' +
              scopeFolderRadios(kb.folders, kb.kbId, selectedValue, 0) + '</div>'
          : '') +
      '</div>';
  }

  function kbScopeSection(title, kbs, selectedValue) {
    if (!kbs.length) return '';
    const showKbName = !(kbs.length === 1 && kbs[0].kbName === '我的知识库');
    return '<div class="kb-scope-section">' +
        '<div class="kb-scope-section-title">' + esc(title) + '</div>' +
        kbs.map((kb) => kbScopeGroupHtml(kb, selectedValue, showKbName)).join('') +
      '</div>';
  }

  async function openKbScopePicker() {
    if (!aiConversationId) {
      try {
        await ensureAiConversation();
      } catch (e) {
        handleLoadError(e);
        return;
      }
    }
    let tree;
    try {
      [tree] = await Promise.all([
        window.HCApi.request('/ai/kb-tree'),
        aiScope ? Promise.resolve() : refreshAiScope()
      ]);
    } catch (e) {
      handleLoadError(e);
      return;
    }
    if (!aiScope) {
      toast('知识库范围加载失败，请稍后重试');
      return;
    }
    const selectedValue = currentScopeValue();
    const mine = (tree || []).filter((kb) => kb.scope === 'PERSONAL'
      && (kb.mine === true || (kb.mine !== false && String(kb.ownerId) === String(state.me.id))));
    const shared = (tree || []).filter((kb) => kb.scope === 'PERSONAL' && !mine.includes(kb));
    const groups = (tree || []).filter((kb) => kb.scope === 'GROUP');
    const globals = (tree || []).filter((kb) => kb.scope === 'GLOBAL');
    const sections = kbScopeSection('我的知识库', mine, selectedValue) +
      kbScopeSection('共享给我的', shared, selectedValue) +
      kbScopeSection('群知识库', groups, selectedValue) +
      kbScopeSection('公共知识库', globals, selectedValue);
    openModal(
      '<h3>选择知识库</h3>' +
      '<div class="kb-scope-tip">选一个目录作为本次对话的检索范围；选父目录会自动包含子目录。' +
        '群知识库需要手动选择。</div>' +
      '<form id="kbScopeForm" class="kb-scope-form">' +
        '<div class="kb-scope-list">' +
          '<label class="kb-scope-default kb-scope-choice">' +
            '<input type="radio" name="kbScopeChoice" value="default"' +
              (selectedValue === 'default' ? ' checked' : '') + '>' +
            '<span><b>默认范围</b><small>我的知识库 + 公共知识库</small></span>' +
          '</label>' +
          (sections || '<div class="empty" style="padding:18px">暂无可读知识库</div>') +
          '<label class="kb-scope-default kb-scope-choice">' +
            '<input type="radio" name="kbScopeChoice" value="none"' +
              (selectedValue === 'none' ? ' checked' : '') + '>' +
            '<span><b>不使用知识库</b><small>只使用通用知识和内置 FAQ</small></span>' +
          '</label>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button class="btn-soft" type="button" data-action="open-knowledge">管理我的知识库</button>' +
          '<button class="btn-soft" type="button" data-action="modal-close">取消</button>' +
          '<button class="btn-primary" type="submit">确定</button>' +
        '</div>' +
      '</form>'
    );
  }

  async function saveAiScope(form) {
    if (!aiConversationId) return;
    const choice = form.querySelector('input[name="kbScopeChoice"]:checked');
    const value = choice ? choice.value : 'default';
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      if (value === 'default') {
        await window.HCApi.request('/ai/chat/scope?sessionId=' +
          encodeURIComponent(aiConversationId), { method: 'DELETE' });
        aiScope = await window.HCApi.request('/ai/chat/scope?sessionId=' +
          encodeURIComponent(aiConversationId));
      } else if (value === 'none') {
        aiScope = await window.HCApi.request('/ai/chat/scope', {
          method: 'PUT', body: { sessionId: aiConversationId, items: [] }
        });
      } else if (value.startsWith('kb:')) {
        aiScope = await window.HCApi.request('/ai/chat/scope', {
          method: 'PUT',
          body: { sessionId: aiConversationId, items: [{ kbId: value.slice(3), folderIds: [] }] }
        });
      } else if (value.startsWith('folder:')) {
        const [, kbId, folderId] = value.split(':');
        aiScope = await window.HCApi.request('/ai/chat/scope', {
          method: 'PUT',
          body: {
            sessionId: aiConversationId,
            items: [{ kbId, folderIds: [folderId] }]
          }
        });
      }
      closeModal();
      renderMain();
      toast(value === 'none' ? '已设为不使用知识库' : '知识库已切换');
    } catch (e) {
      handleLoadError(e);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function resetAiScope() {
    if (!aiConversationId) return;
    try {
      await window.HCApi.request('/ai/chat/scope?sessionId=' +
        encodeURIComponent(aiConversationId), { method: 'DELETE' });
      aiScope = await window.HCApi.request('/ai/chat/scope?sessionId=' +
        encodeURIComponent(aiConversationId));
      closeModal();
      renderMain();
      toast('已恢复默认检索范围');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function knowledgeHeaderHtml(kb) {
    return '<header class="chat-head">' +
        '<div class="chat-head-left">' +
          '<button class="icon-btn" data-action="knowledge-back" title="返回 AI 对话">‹</button>' +
          '<div class="who"><div class="who-text"><div class="who-name">我的知识库</div>' +
            '<div class="who-sub">' + esc(kb ? kb.kbName : '') +
              ' · 最多 3 层 · 选目录即可作为 RAG 范围</div></div></div>' +
        '</div>' +
      '</header>';
  }

  function knowledgeDocumentRows(documents, canWrite, selectedFolder) {
    if (!documents.length) {
      return '<div class="empty" style="padding:18px">' +
        (selectedFolder ? '这个文件夹还没有文档' : '还没有文档，上传一个吧') + '</div>';
    }
    return documents.map((document) => {
      const busy = document.status === 'PENDING' || document.status === 'PROCESSING';
      return '<div class="kb-doc-row"><div class="kb-doc-main">' +
          '<div class="kb-doc-title">' + esc(document.title) + ' ' + kbStatusTag(document.status) +
            ' <span class="tag gray">v' + Number(document.version || 1) + '</span></div>' +
          '<div class="kb-doc-sub">' + esc(document.sourceType) + ' · ' +
            esc(formatBytes(document.sizeBytes || 0)) + ' · ' +
            Number(document.chunkCount || 0) + ' 个切片 · ' +
            esc(formatListTime(document.createdAt)) +
            (document.folderPath ? ' · 📁 ' + esc(document.folderPath) : '') + '</div>' +
          (document.errorMessage
            ? '<div class="kb-doc-error">' + esc(document.errorMessage) + '</div>' : '') +
        '</div><div class="kb-doc-actions">' +
          '<button class="btn-soft" data-action="kb-doc-chunks" data-kb="' + kbCurrent.id +
            '" data-doc="' + document.id + '">切片</button>' +
          '<button class="btn-soft" data-action="kb-doc-versions" data-kb="' + kbCurrent.id +
            '" data-doc="' + document.id + '" data-name="' + esc(document.title) + '">版本</button>' +
          (canWrite
            ? '<button class="btn-soft" data-action="kb-doc-move" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '" data-name="' + esc(document.title) + '">移动</button>' +
              '<button class="btn-soft" data-action="kb-doc-reindex" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '"' + (busy ? ' disabled' : '') + '>重建索引</button>' +
              '<button class="btn-soft danger" data-action="kb-doc-delete" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '">删除</button>' : '') +
        '</div></div>';
    }).join('');
  }

  function knowledgeFolderPanel(documents, canWrite, selectedFolder) {
    return '<aside class="kb-folder-tree">' +
        '<div class="kb-folder-tree-head"><span>文件夹</span>' +
          (canWrite ? '<button type="button" class="kb-folder-add" data-action="kb-folder-create" ' +
            'title="新建文件夹">＋</button>' : '') +
        '</div>' +
        '<button type="button" class="kb-folder-row kb-folder-root' +
          (selectedFolder ? '' : ' active') + '" data-action="kb-folder-open" data-folder="">' +
          '<span class="kb-folder-icon">📚</span><span class="kb-folder-name">全部资料</span>' +
          '<span class="kb-folder-count">' + documents.length + '</span></button>' +
        kbFolderTreeHtml(kbFolderTree, 0) +
        (selectedFolder && canWrite
          ? '<div class="kb-folder-tree-actions">' +
              '<button type="button" class="btn-soft" data-action="kb-folder-rename" ' +
                'data-folder="' + selectedFolder.id + '" data-name="' + esc(selectedFolder.name) + '">重命名</button>' +
              '<button type="button" class="btn-soft danger" data-action="kb-folder-delete" ' +
                'data-folder="' + selectedFolder.id + '" data-name="' + esc(selectedFolder.name) + '">删除</button>' +
            '</div>' : '') +
      '</aside>';
  }

  function knowledgeViewHtml() {
    if (knowledgeLoading) {
      return '<div class="knowledge-view">' + knowledgeHeaderHtml(null) +
        '<div class="knowledge-loading"><span class="kb-spinner"></span>正在加载知识库…</div></div>';
    }
    if (knowledgeError) {
      return '<div class="knowledge-view">' + knowledgeHeaderHtml(null) +
        '<div class="knowledge-loading">' + esc(knowledgeError) +
        ' <button class="btn-soft" data-action="open-knowledge">重试</button></div></div>';
    }
    const kb = personalKbs.find((item) => String(item.kbId) === String(knowledgeKbId))
      || personalKbs[0];
    if (!kb) {
      return '<div class="knowledge-view">' + knowledgeHeaderHtml(null) +
        '<div class="knowledge-loading">还没有个人知识库</div></div>';
    }
    if (!kbCurrent || String(kbCurrent.id) !== String(kb.kbId)) {
      kbCurrent = {
        id: String(kb.kbId), name: kb.kbName, scope: 'PERSONAL',
        canWrite: true, canManage: true
      };
    }
    const documents = kbDocuments || [];
    const canWrite = true;
    const selectedFolder = kbSelectedFolderId
      ? findKbFolder(kbFolderTree, kbSelectedFolderId) : null;
    const selectedPath = selectedFolder ? selectedFolder.path : '';
    const subtreeIds = selectedFolder
      ? kbFolderSubtreeIds(kbFolderTree, kbSelectedFolderId) : null;
    const visibleDocuments = selectedFolder
      ? documents.filter((document) => document.folderId != null
          && subtreeIds.has(String(document.folderId)))
      : documents;
    const busy = documents.some((document) =>
      document.status === 'PENDING' || document.status === 'PROCESSING');
    const kbSelect = personalKbs.length > 1
      ? '<select id="knowledgeKbSelect" class="knowledge-kb-select">' +
          personalKbs.map((item) => '<option value="' + item.kbId + '"' +
            (String(item.kbId) === String(kb.kbId) ? ' selected' : '') + '>' +
            esc(item.kbName) + '</option>').join('') +
        '</select>'
      : '';
    const uploadFolderLabel = selectedFolder
      ? '上传到：' + (selectedPath || selectedFolder.name)
      : '上传到：根目录';
    const mainPanel =
      '<section class="kb-folder-main">' +
        '<form id="kbUploadForm" data-kb="' + kbCurrent.id + '" data-folder="' +
          (selectedFolder ? selectedFolder.id : '') + '" class="kb-upload-form">' +
          '<div class="kb-upload-folder">' + esc(uploadFolderLabel) + '</div>' +
          '<div class="field-row">' +
            '<div class="field"><label>选择文档</label>' +
              '<input id="kbFileInput" name="file" type="file" accept=".pdf,.docx,.md,.txt" required></div>' +
            '<div class="field"><label>标题（可选）</label>' +
              '<input name="title" maxlength="200" placeholder="默认使用文件名"></div>' +
          '</div>' +
          '<div class="modal-actions"><button class="btn-primary" type="submit">上传到当前目录</button></div>' +
        '</form>' +
        (busy ? '<div class="kb-busy-banner"><span class="kb-spinner"></span>' +
          '文档正在后台解析和生成向量，页面会自动刷新；状态变为「可用」后即可检索。</div>' : '') +
        '<div id="kbDocList" class="kb-doc-list">' +
          knowledgeDocumentRows(visibleDocuments, canWrite, selectedFolder) + '</div>' +
        '<form id="kbSearchForm" data-kb="' + kbCurrent.id + '" class="kb-search-form">' +
          '<div class="kb-search-row"><input name="query" maxlength="2000" placeholder="测试检索当前知识库">' +
          '<button class="btn-soft" type="submit">检索测试</button></div>' +
          '<div id="kbSearchResults" class="kb-search-results"></div>' +
        '</form>' +
      '</section>';
    if (busy) scheduleKbPoll();
    return '<div class="knowledge-view">' + knowledgeHeaderHtml(kb) +
      '<div class="knowledge-scroll">' +
        '<div class="knowledge-toolbar">' + kbSelect +
          '<span class="kb-folder-path">' + esc(selectedPath || '全部资料') + '</span>' +
          '<button class="btn-soft" type="button" data-action="kb-folder-create">＋ 新建文件夹</button>' +
        '</div>' +
        '<div class="kb-folder-layout">' +
          knowledgeFolderPanel(documents, canWrite, selectedFolder) + mainPanel +
        '</div>' +
      '</div></div>';
  }

  async function openKnowledgeView() {
    view = 'knowledge';
    knowledgeLoading = true;
    knowledgeError = '';
    render();
    try {
      const kbs = await window.HCApi.request('/ai/my-knowledge');
      personalKbs = kbs || [];
      if (!personalKbs.length) {
        knowledgeLoading = false;
        knowledgeError = '没有可用的个人知识库';
        render();
        return;
      }
      const kb = personalKbs.find((item) => String(item.kbId) === String(knowledgeKbId))
        || personalKbs[0];
      knowledgeKbId = String(kb.kbId);
      kbCurrent = {
        id: String(kb.kbId), name: kb.kbName, scope: 'PERSONAL',
        canWrite: true, canManage: true
      };
      kbFolderTree = kb.folders || [];
      kbSelectedFolderId = null;
      const documents = await window.HCApi.request('/ai/kbs/' + kb.kbId + '/documents');
      kbDocuments = documents || [];
      knowledgeLoading = false;
      render();
    } catch (e) {
      knowledgeLoading = false;
      knowledgeError = e.message || '知识库加载失败';
      render();
    }
  }

  async function loadKnowledgeKb(kbId) {
    const kbs = await window.HCApi.request('/ai/my-knowledge');
    personalKbs = kbs || [];
    const kb = personalKbs.find((item) => String(item.kbId) === String(kbId))
      || personalKbs[0];
    if (!kb) {
      throw new Error('知识库不存在');
    }
    const sameKb = String(kbId) === String(knowledgeKbId);
    knowledgeKbId = String(kb.kbId);
    kbCurrent = {
      id: String(kb.kbId), name: kb.kbName, scope: 'PERSONAL',
      canWrite: true, canManage: true
    };
    kbFolderTree = kb.folders || [];
    if (!sameKb || (kbSelectedFolderId
        && !findKbFolder(kbFolderTree, kbSelectedFolderId))) {
      kbSelectedFolderId = null;
    }
    const documents = await window.HCApi.request('/ai/kbs/' + kb.kbId + '/documents');
    kbDocuments = documents || [];
    if (view === 'knowledge') renderMain();
  }

  async function refreshKbPage(kbId) {
    if (view === 'knowledge') {
      await loadKnowledgeKb(kbId);
    } else {
      await openKbDetail(kbId, kbCurrent ? kbCurrent.name : '知识库');
    }
  }

  async function openKbManager() {
    if (kbPollTimer) {
      clearTimeout(kbPollTimer);
      kbPollTimer = null;
    }
    kbCurrent = null;
    kbDocStatuses = new Map();
    try {
      const [bases, groups] = await Promise.all([
        window.HCApi.request('/ai/kbs'),
        window.HCApi.request('/groups').catch(() => [])
      ]);
      kbGroups = groups || [];
      kbCache = new Map((bases || []).map((kb) => [String(kb.id), kb]));
      const rows = visibleBases.length
        ? visibleBases.map((kb) =>
            '<div class="kb-row"><div class="kb-row-main">' +
              '<div class="kb-row-title">' + esc(kb.name) + '</div>' +
              '<div class="kb-row-sub">' + esc(kb.description || '暂无描述') +
                ' · ' + Number(kb.documentCount || 0) + ' 个文档</div></div>' +
              '<div class="kb-row-actions">' +
                '<span class="tag ' + (kb.scope === 'PERSONAL' ? 'gray' : '') + '">' +
                  esc(kbScopeLabel(kb)) + '</span>' +
                '<button class="btn-soft" data-action="open-kb" data-kb="' + kb.id +
                  '" data-name="' + esc(kb.name) + '">' + (kb.canManage ? '管理' : '查看') + '</button>' +
                (kb.canManage
                  ? '<button class="btn-soft danger" data-action="delete-kb" data-kb="' + kb.id +
                    '" data-name="' + esc(kb.name) + '">删除</button>' : '') +
              '</div></div>').join('')
        : '<div class="empty" style="padding:18px">还没有知识库，先创建一个吧</div>';
      const isAdmin = state.me.role === 'ADMIN';
      const managedGroups = kbGroups.filter((group) =>
        group.myRole === 'OWNER' || group.myRole === 'ADMIN');
      const groupOptions = managedGroups.length
        ? '<option value="">选择群（群知识库必选）</option>' + managedGroups.map((group) =>
            '<option value="' + group.id + '">' + esc(group.name) + '</option>').join('')
        : '<option value="">暂无可管理的群</option>';
      const scopeOptions = (isAdmin ? '<option value="GLOBAL">全局知识库</option>' : '') +
        '<option value="GROUP"' + (isAdmin ? '' : ' selected') + '>群知识库</option>';
      const allBases = bases || [];
      const visibleBases = isAdmin
        ? allBases : allBases.filter((kb) => kb.scope !== 'PERSONAL');
      openModal(
        '<h3>知识库管理</h3>' +
        '<form id="kbCreateForm" class="kb-create-form">' +
          '<div class="field"><label>知识库名称</label>' +
            '<input name="name" maxlength="64" placeholder="例如：产品手册" required></div>' +
          '<div class="field"><label>描述</label>' +
            '<input name="description" maxlength="512" placeholder="这个知识库包含什么内容"></div>' +
          '<div class="field"><label>类型</label><select name="scope">' + scopeOptions + '</select></div>' +
          '<div class="field"><label>所属群（群知识库必选）</label><select name="groupId">' +
            groupOptions + '</select></div>' +
          '<div class="field"><label>全局库可见性（仅管理员）</label><select name="visibility">' +
            '<option value="PUBLIC">公开：所有用户可检索</option>' +
            '<option value="PRIVATE">私有：仅授权用户可检索</option></select></div>' +
          '<div class="modal-actions">' +
            (isAdmin ? '<button class="btn-soft" type="button" data-action="open-kb-usage">AI 用量</button>' : '') +
            '<button class="btn-soft" type="button" data-action="modal-close">关闭</button>' +
            '<button class="btn-primary" type="submit">创建知识库</button></div>' +
        '</form>' +
        '<div class="kb-list">' + rows + '</div>'
      );
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function createKnowledgeBase(form) {
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    if (!name) {
      toast('请填写知识库名称');
      return;
    }
    const scope = String(data.get('scope') || 'PERSONAL');
    const groupId = String(data.get('groupId') || '');
    if (scope === 'GROUP' && !groupId) {
      toast('群知识库需要选择所属群');
      return;
    }
    try {
      await window.HCApi.request('/ai/kbs', {
        method: 'POST',
        body: {
          name,
          description: String(data.get('description') || '').trim(),
          visibility: String(data.get('visibility') || 'PUBLIC'),
          scope,
          groupId: scope === 'GROUP' ? groupId : null
        }
      });
      toast('知识库已创建');
      await openKbManager();
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteKnowledgeBase(kbId, name) {
    if (!confirm('删除知识库「' + (name || '') + '」及其全部文档和向量？')) return;
    try {
      await window.HCApi.request('/ai/kbs/' + kbId, { method: 'DELETE' });
      toast('知识库已删除');
      await openKbManager();
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openKbDetail(kbId, name) {
    const cached = kbCache.get(String(kbId));
    kbCurrent = Object.assign({
      id: String(kbId), name: name || '知识库', canWrite: false, canManage: false
    }, cached || {});
    kbCurrent.id = String(kbId);
    if (!cached) {
      try {
        const bases = await window.HCApi.request('/ai/kbs');
        kbCache = new Map((bases || []).map((kb) => [String(kb.id), kb]));
        const kb = kbCache.get(String(kbId));
        if (kb) kbCurrent = Object.assign(kbCurrent, kb);
      } catch (e) {
        // 没有缓存时仍允许查看公开文档
      }
    }
    try {
      const [documents, folders] = await Promise.all([
        window.HCApi.request('/ai/kbs/' + kbId + '/documents'),
        window.HCApi.request('/ai/kbs/' + kbId + '/folders').catch(() => [])
      ]);
      kbFolderTree = folders || [];
      kbDocuments = documents || [];
      if (kbSelectedFolderId && !findKbFolder(kbFolderTree, kbSelectedFolderId)) {
        kbSelectedFolderId = null;
      }
      renderKbDetail(kbDocuments);
    } catch (e) {
      handleLoadError(e);
    }
  }

  function findKbFolder(folders, folderId) {
    for (const folder of folders || []) {
      if (String(folder.id) === String(folderId)) return folder;
      const found = findKbFolder(folder.children || [], folderId);
      if (found) return found;
    }
    return null;
  }

  function kbFolderSubtreeIds(folders, folderId) {
    const target = findKbFolder(folders, folderId);
    if (!target) return new Set();
    const ids = new Set();
    const walk = (node) => {
      ids.add(String(node.id));
      (node.children || []).forEach(walk);
    };
    walk(target);
    return ids;
  }

  function kbFolderTreeHtml(folders, depth) {
    return (folders || []).map((folder) => {
      const active = String(kbSelectedFolderId || '') === String(folder.id);
      return '<div class="kb-folder-node">' +
        '<button type="button" class="kb-folder-row' + (active ? ' active' : '') + '" ' +
          'data-action="kb-folder-open" data-folder="' + folder.id + '" ' +
          'style="padding-left:' + (10 + depth * 14) + 'px">' +
          '<span class="kb-folder-icon">' + ((folder.children || []).length ? '▾' : '📁') + '</span>' +
          '<span class="kb-folder-name">' + esc(folder.name) + '</span>' +
          '<span class="kb-folder-count">' + Number(folder.documentCount || 0) + '</span>' +
        '</button>' +
        kbFolderTreeHtml(folder.children || [], depth + 1) +
      '</div>';
    }).join('');
  }

  function renderKbDetail(documents) {
    if (!kbCurrent || !$('#modalRoot') || $('#modalRoot').classList.contains('hidden')) return;
    documents.forEach((document) => {
      const id = String(document.id);
      const previous = kbDocStatuses.get(id);
      if ((previous === 'PENDING' || previous === 'PROCESSING') && document.status === 'READY') {
        toast('「' + document.title + '」入库完成，可以检索了');
      } else if ((previous === 'PENDING' || previous === 'PROCESSING')
          && document.status === 'FAILED') {
        toast('「' + document.title + '」入库失败：' + (document.errorMessage || '请查看详情'));
      }
      kbDocStatuses.set(id, document.status);
    });
    const canWrite = Boolean(kbCurrent.canWrite);
    const selectedFolder = kbSelectedFolderId
      ? findKbFolder(kbFolderTree, kbSelectedFolderId) : null;
    const selectedPath = selectedFolder ? selectedFolder.path : '';
    const subtreeIds = selectedFolder
      ? kbFolderSubtreeIds(kbFolderTree, kbSelectedFolderId) : null;
    const visibleDocuments = selectedFolder
      ? documents.filter((document) => document.folderId != null
          && subtreeIds.has(String(document.folderId)))
      : documents;
    const rows = visibleDocuments.length
      ? visibleDocuments.map((document) => {
          const busy = document.status === 'PENDING' || document.status === 'PROCESSING';
          return '<div class="kb-doc-row"><div class="kb-doc-main">' +
            '<div class="kb-doc-title">' + esc(document.title) + ' ' + kbStatusTag(document.status) +
              ' <span class="tag gray">v' + Number(document.version || 1) + '</span></div>' +
            '<div class="kb-doc-sub">' + esc(document.sourceType) + ' · ' +
              esc(formatBytes(document.sizeBytes || 0)) + ' · ' +
              Number(document.chunkCount || 0) + ' 个切片 · ' +
              esc(formatListTime(document.createdAt)) +
              (document.folderPath ? ' · 📁 ' + esc(document.folderPath) : '') + '</div>' +
            (document.errorMessage
              ? '<div class="kb-doc-error">' + esc(document.errorMessage) + '</div>' : '') +
            '</div><div class="kb-doc-actions">' +
              '<button class="btn-soft" data-action="kb-doc-chunks" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '">切片</button>' +
              '<button class="btn-soft" data-action="kb-doc-versions" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '" data-name="' + esc(document.title) + '">版本</button>' +
              (canWrite ? '<button class="btn-soft" data-action="kb-doc-move" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '" data-name="' + esc(document.title) + '">移动</button>' +
                '<button class="btn-soft" data-action="kb-doc-reindex" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '"' + (busy ? ' disabled' : '') + '>重建索引</button>' +
                '<button class="btn-soft danger" data-action="kb-doc-delete" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '">删除</button>' : '') +
            '</div></div>';
        }).join('')
      : '<div class="empty" style="padding:18px">' +
          (selectedFolder ? '这个文件夹还没有文档' : '还没有文档，上传一个吧') + '</div>';
    const busy = documents.some((document) =>
      document.status === 'PENDING' || document.status === 'PROCESSING');
    const treeHtml = kbFolderTreeHtml(kbFolderTree, 0);
    const folderPanel =
      '<aside class="kb-folder-tree">' +
        '<div class="kb-folder-tree-head"><span>文件夹</span>' +
          (canWrite
            ? '<button type="button" class="kb-folder-add" data-action="kb-folder-create" ' +
              'title="新建文件夹">＋</button>' : '') +
        '</div>' +
        '<button type="button" class="kb-folder-row kb-folder-root' +
          (selectedFolder ? '' : ' active') + '" data-action="kb-folder-open" data-folder="">' +
          '<span class="kb-folder-icon">📚</span><span class="kb-folder-name">全部文档</span>' +
          '<span class="kb-folder-count">' + documents.length + '</span></button>' +
        treeHtml +
        (selectedFolder && canWrite
          ? '<div class="kb-folder-tree-actions">' +
              '<button type="button" class="btn-soft" data-action="kb-folder-rename" ' +
                'data-folder="' + selectedFolder.id + '" data-name="' + esc(selectedFolder.name) + '">重命名</button>' +
              '<button type="button" class="btn-soft danger" data-action="kb-folder-delete" ' +
                'data-folder="' + selectedFolder.id + '" data-name="' + esc(selectedFolder.name) + '">删除</button>' +
            '</div>' : '') +
      '</aside>';
    const uploadFolderLabel = selectedFolder
      ? '上传到：' + (selectedPath || selectedFolder.name)
      : '上传到：根目录';
    const mainPanel =
      '<section class="kb-folder-main">' +
        (canWrite
          ? '<form id="kbUploadForm" data-kb="' + kbCurrent.id + '" data-folder="' +
              (selectedFolder ? selectedFolder.id : '') + '" class="kb-upload-form">' +
              '<div class="kb-upload-folder">' + esc(uploadFolderLabel) + '</div>' +
              '<div class="field"><label>选择文档</label>' +
                '<input id="kbFileInput" name="file" type="file" accept=".pdf,.docx,.md,.txt" required></div>' +
              '<div class="field"><label>文档标题（可选）</label>' +
                '<input name="title" maxlength="200" placeholder="不填则使用文件名"></div>' +
              '<div class="modal-actions"><button class="btn-primary" type="submit">上传并入库</button></div>' +
            '</form>'
          : '<div class="kb-hint" style="margin-bottom:10px">你对该知识库只有检索权限。</div>') +
        (busy ? '<div class="kb-busy-banner"><span class="kb-spinner"></span>' +
          '文档正在后台解析和生成向量，页面会自动刷新；状态变为「可用」后即可检索。</div>' : '') +
        '<div id="kbDocList" class="kb-doc-list">' + rows + '</div>' +
        '<form id="kbSearchForm" data-kb="' + kbCurrent.id + '" class="kb-search-form">' +
          '<div class="kb-search-row"><input name="query" maxlength="2000" placeholder="测试检索这个知识库">' +
          '<button class="btn-soft" type="submit">检索测试</button></div>' +
          '<div id="kbSearchResults" class="kb-search-results"></div>' +
        '</form>' +
      '</section>';
    openModal(
      '<h3>知识库 · ' + esc(kbCurrent.name) + '</h3>' +
      '<div class="kb-toolbar">' +
        '<button class="btn-soft" type="button" data-action="open-kb-manager">返回列表</button>' +
        '<span class="tag ' + (kbCurrent.scope === 'PERSONAL' ? 'gray' : '') + '">' +
          esc(kbScopeLabel(kbCurrent)) + '</span>' +
        (selectedFolder
          ? '<span class="kb-folder-path">' + esc(selectedPath || selectedFolder.name) + '</span>' : '') +
        (kbCurrent.canManage
          ? '<button class="btn-soft" type="button" data-action="open-kb-acl" data-kb="' + kbCurrent.id +
            '" data-name="' + esc(kbCurrent.name) + '">成员权限</button>' : '') +
        '<span class="kb-hint">支持 PDF / DOCX / MD / TXT（扫描版 PDF 自动 OCR），单文件不超过 20MB</span>' +
      '</div>' +
      '<div class="kb-folder-layout">' + folderPanel + mainPanel + '</div>' +
      '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">关闭</button></div>'
    );
    if (busy) scheduleKbPoll();
  }

  function scheduleKbPoll() {
    if (kbPollTimer) clearTimeout(kbPollTimer);
    kbPollTimer = setTimeout(async () => {
      kbPollTimer = null;
      if (!kbCurrent || !$('#kbDocList')) return;
      try {
        const documents = await window.HCApi.request('/ai/kbs/' + kbCurrent.id + '/documents');
        kbDocuments = documents || [];
        if (view === 'knowledge') {
          renderMain();
        } else {
          renderKbDetail(kbDocuments);
        }
      } catch (e) {
        // 轮询失败保持当前页面，下一次操作再重试
      }
    }, 2500);
  }

  function openKbFolder(folderId) {
    kbSelectedFolderId = folderId ? String(folderId) : null;
    if (view === 'knowledge') {
      renderMain();
    } else {
      renderKbDetail(kbDocuments);
    }
  }

  async function createKbFolder() {
    if (!kbCurrent) return;
    const name = prompt('新建文件夹名称');
    if (!name || !name.trim()) return;
    try {
      const created = await window.HCApi.request('/ai/kbs/' + kbCurrent.id + '/folders', {
        method: 'POST',
        body: { name: name.trim(), parentId: kbSelectedFolderId || null }
      });
      kbSelectedFolderId = String(created.id);
      await refreshKbPage(kbCurrent.id);
      toast('文件夹已创建');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function renameKbFolder(folderId, currentName) {
    if (!kbCurrent) return;
    const name = prompt('重命名文件夹', currentName || '');
    if (!name || !name.trim() || name.trim() === currentName) return;
    try {
      await window.HCApi.request('/ai/kbs/' + kbCurrent.id + '/folders/' + folderId, {
        method: 'PATCH', body: { name: name.trim() }
      });
      await refreshKbPage(kbCurrent.id);
      toast('文件夹已重命名');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteKbFolder(folderId, name) {
    if (!kbCurrent) return;
    if (!confirm('删除文件夹「' + name + '」？请先移走其中的文档和子文件夹。')) return;
    try {
      await window.HCApi.request('/ai/kbs/' + kbCurrent.id + '/folders/' + folderId,
        { method: 'DELETE' });
      kbSelectedFolderId = null;
      await refreshKbPage(kbCurrent.id);
      toast('文件夹已删除');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function kbFolderOptions(folders, depth) {
    return (folders || []).map((folder) =>
      '<option value="' + folder.id + '">' +
        '&nbsp;'.repeat(depth * 2) + esc(folder.path || folder.name) +
      '</option>' +
      kbFolderOptions(folder.children || [], depth + 1)).join('');
  }

  function openKbDocMove(kbId, documentId, name) {
    openModal(
      '<h3>移动文档</h3>' +
      '<form id="kbMoveDocForm" data-kb="' + kbId + '" data-doc="' + documentId + '">' +
        '<div class="kb-hint" style="margin-bottom:10px">' + esc(name || '') + '</div>' +
        '<div class="field"><label>目标文件夹</label>' +
          '<select name="folderId"><option value="">根目录</option>' +
            kbFolderOptions(kbFolderTree, 0) + '</select></div>' +
        '<div class="modal-actions">' +
          '<button class="btn-soft" type="button" data-action="modal-close">取消</button>' +
          '<button class="btn-primary" type="submit">移动</button>' +
        '</div>' +
      '</form>'
    );
  }

  async function submitKbMove(form) {
    const folderValue = form.querySelector('select[name="folderId"]');
    const folderId = folderValue && folderValue.value ? folderValue.value : null;
    try {
      await window.HCApi.request(
        '/ai/kbs/' + form.dataset.kb + '/documents/' + form.dataset.doc + '/folder',
        { method: 'PATCH', body: { folderId } });
      await refreshKbPage(form.dataset.kb);
      toast('文档已移动');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function submitKbUpload(form) {
    const input = form.querySelector('input[name="file"]');
    const file = input && input.files ? input.files[0] : null;
    if (!file) {
      toast('请选择文档');
      return;
    }
    const data = new FormData();
    data.append('file', file);
    const title = form.querySelector('input[name="title"]');
    if (title && title.value.trim()) data.append('title', title.value.trim());
    if (form.dataset.folder) data.append('folderId', form.dataset.folder);
    const submit = form.querySelector('button[type="submit"]');
    if (submit) {
      submit.disabled = true;
      submit.textContent = '上传中…';
    }
    try {
      const uploaded = await window.HCApi.request('/ai/kbs/' + form.dataset.kb + '/documents', {
        method: 'POST', body: data
      });
      kbDocStatuses.set(String(uploaded.id), 'PENDING');
      toast('「' + (uploaded.title || file.name) + '」已上传，正在后台解析…');
      await refreshKbPage(form.dataset.kb);
    } catch (e) {
      handleLoadError(e);
    } finally {
      if (submit && submit.isConnected) {
        submit.disabled = false;
        submit.textContent = '上传并入库';
      }
    }
  }

  async function deleteKbDocument(kbId, documentId) {
    if (!confirm('删除这个文档及其全部切片？')) return;
    try {
      await window.HCApi.request('/ai/kbs/' + kbId + '/documents/' + documentId,
        { method: 'DELETE' });
      toast('文档已删除');
      await refreshKbPage(kbId);
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function reindexKbDocument(kbId, documentId) {
    try {
      await window.HCApi.request('/ai/kbs/' + kbId + '/documents/' + documentId + '/reindex',
        { method: 'POST' });
      toast('已提交重建索引任务');
      await refreshKbPage(kbId);
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openKbChunks(kbId, documentId) {
    try {
      const chunks = await window.HCApi.request(
        '/ai/kbs/' + kbId + '/documents/' + documentId + '/chunks');
      const rows = (chunks || []).length
        ? chunks.map((chunk) =>
            '<div class="kb-chunk"><div class="kb-chunk-head">#' + (chunk.chunkIndex + 1) +
              (chunk.pageNo ? ' · 第 ' + chunk.pageNo + ' 页' : '') +
              (chunk.sectionTitle ? ' · ' + esc(chunk.sectionTitle) : '') + '</div>' +
              '<div class="kb-chunk-text">' + esc(chunk.content) + '</div></div>').join('')
        : '<div class="empty" style="padding:18px">暂无切片</div>';
      openModal('<h3>文档切片</h3>' + rows +
        '<div class="modal-actions"><button class="btn-soft" data-action="open-kb" data-kb="' +
        kbId + '" data-name="' + esc(kbCurrent ? kbCurrent.name : '知识库') + '">返回</button></div>');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openKbVersions(kbId, documentId, name) {
    try {
      const versions = await window.HCApi.request(
        '/ai/kbs/' + kbId + '/documents/' + documentId + '/versions');
      const rows = (versions || []).length
        ? versions.map((version) =>
            '<div class="kb-doc-row"><div class="kb-doc-main">' +
              '<div class="kb-doc-title">v' + Number(version.version) +
                (version.current ? ' <span class="tag">当前</span>' : '') + ' ' +
                kbStatusTag(version.status) + '</div>' +
              '<div class="kb-doc-sub">' + esc(version.fileName) + ' · ' +
                esc(formatBytes(version.sizeBytes || 0)) + ' · ' +
                Number(version.chunkCount || 0) + ' 个切片 · ' +
                esc(formatListTime(version.createdAt)) + '</div>' +
              (version.errorMessage
                ? '<div class="kb-doc-error">' + esc(version.errorMessage) + '</div>' : '') +
            '</div><div class="kb-doc-actions">' +
              (kbCurrent && kbCurrent.canWrite && !version.current && version.status === 'READY'
                ? '<button class="btn-soft" data-action="restore-kb-version" data-kb="' + kbId +
                  '" data-doc="' + documentId + '" data-version="' + version.version +
                  '">恢复此版本</button>' : '') +
            '</div></div>').join('')
        : '<div class="empty" style="padding:18px">暂无版本记录</div>';
      openModal(
        '<h3>版本历史 · ' + esc(name || '文档') + '</h3>' +
        (kbCurrent && kbCurrent.canWrite
          ? '<form id="kbVersionForm" data-kb="' + kbId + '" data-doc="' + documentId +
              '" class="kb-upload-form">' +
              '<div class="field"><label>上传新版本</label>' +
                '<input name="file" type="file" accept=".pdf,.docx,.md,.txt" required></div>' +
              '<div class="field"><label>新标题（可选）</label>' +
                '<input name="title" maxlength="200" placeholder="不填则沿用文件名"></div>' +
              '<div class="modal-actions"><button class="btn-primary" type="submit">上传新版本</button></div>' +
            '</form>' : '') +
        '<div class="kb-doc-list" style="max-height:360px">' + rows + '</div>' +
        '<div class="modal-actions">' +
          '<button class="btn-soft" data-action="open-kb" data-kb="' + kbId +
            '" data-name="' + esc(kbCurrent ? kbCurrent.name : '知识库') + '">返回知识库</button>' +
          '<button class="btn-soft" data-action="modal-close">关闭</button></div>'
      );
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function submitKbVersion(form) {
    const input = form.querySelector('input[name="file"]');
    const file = input && input.files ? input.files[0] : null;
    if (!file) {
      toast('请选择新版本文件');
      return;
    }
    const data = new FormData();
    data.append('file', file);
    const title = form.querySelector('input[name="title"]');
    if (title && title.value.trim()) data.append('title', title.value.trim());
    if (form.dataset.folder) data.append('folderId', form.dataset.folder);
    const submit = form.querySelector('button[type="submit"]');
    if (submit) {
      submit.disabled = true;
      submit.textContent = '上传中…';
    }
    try {
      await window.HCApi.request('/ai/kbs/' + form.dataset.kb + '/documents/' +
        form.dataset.doc + '/versions', { method: 'POST', body: data });
      toast('新版本已上传，正在后台重新入库');
      await refreshKbPage(form.dataset.kb);
    } catch (e) {
      handleLoadError(e);
    } finally {
      if (submit && submit.isConnected) {
        submit.disabled = false;
        submit.textContent = '上传新版本';
      }
    }
  }

  async function restoreKbVersion(kbId, documentId, version) {
    if (!confirm('把这个历史版本恢复为新的当前版本？')) return;
    try {
      await window.HCApi.request('/ai/kbs/' + kbId + '/documents/' + documentId +
        '/versions/' + version + '/restore', { method: 'POST' });
      toast('已提交版本恢复，正在重新入库');
      await refreshKbPage(kbId);
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openKbAcl(kbId, name) {
    try {
      const acls = await window.HCApi.request('/ai/kbs/' + kbId + '/acl');
      const rows = (acls || []).length
        ? acls.map((acl) =>
            '<div class="kb-row"><div class="kb-row-main">' +
              '<div class="kb-row-title">' + esc(acl.nickname || acl.username || ('用户 ' + acl.userId)) +
                ' <span class="tag">' + esc(acl.permission) + '</span></div>' +
              '<div class="kb-row-sub">@' + esc(acl.username || '') + ' · ' +
                esc(formatListTime(acl.createdAt)) + '</div></div>' +
              '<div class="kb-row-actions"><button class="btn-soft danger" data-action="revoke-kb-acl"' +
                ' data-kb="' + kbId + '" data-user="' + acl.userId + '">移除</button></div></div>').join('')
        : '<div class="empty" style="padding:14px">还没有额外授权；知识库所有者与群管理员默认拥有权限</div>';
      openModal(
        '<h3>成员权限 · ' + esc(name || '知识库') + '</h3>' +
        '<div class="kb-hint" style="margin-bottom:8px">READ 可检索；WRITE 可上传/删除文档；MANAGE 还可管理知识库与授权。</div>' +
        '<form id="kbAclForm" data-kb="' + kbId + '" class="kb-create-form">' +
          '<div class="field"><label>用户名</label>' +
            '<input name="username" maxlength="64" placeholder="被授权用户的登录名" required></div>' +
          '<div class="field"><label>权限</label><select name="permission">' +
            '<option value="READ">READ · 仅检索</option>' +
            '<option value="WRITE">WRITE · 检索 + 编辑文档</option>' +
            '<option value="MANAGE">MANAGE · 完整管理</option></select></div>' +
          '<div class="modal-actions"><button class="btn-primary" type="submit">授权</button></div>' +
        '</form>' +
        '<div class="kb-list" style="max-height:260px">' + rows + '</div>' +
        '<div class="modal-actions"><button class="btn-soft" data-action="open-kb" data-kb="' + kbId +
          '" data-name="' + esc(name || '知识库') + '">返回</button>' +
          '<button class="btn-soft" data-action="modal-close">关闭</button></div>'
      );
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function grantKbAcl(form) {
    const data = new FormData(form);
    const username = String(data.get('username') || '').trim();
    if (!username) {
      toast('请填写用户名');
      return;
    }
    try {
      await window.HCApi.request('/ai/kbs/' + form.dataset.kb + '/acl', {
        method: 'POST',
        body: { username, permission: String(data.get('permission') || 'READ') }
      });
      toast('授权成功');
      await openKbAcl(form.dataset.kb, kbCurrent ? kbCurrent.name : '知识库');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function revokeKbAcl(kbId, userId) {
    if (!confirm('移除该用户的显式权限？')) return;
    try {
      await window.HCApi.request('/ai/kbs/' + kbId + '/acl/' + userId, { method: 'DELETE' });
      toast('权限已移除');
      await openKbAcl(kbId, kbCurrent ? kbCurrent.name : '知识库');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openKbUsage() {
    try {
      const usage = await window.HCApi.request('/ai/usage?days=30');
      const items = (usage.items || []).length
        ? usage.items.map((item) =>
            '<div class="kb-row"><div class="kb-row-main">' +
              '<div class="kb-row-title">' + esc(item.date) + ' · ' + esc(item.type) + '</div>' +
              '<div class="kb-row-sub">' + esc(item.model) + ' · ' +
                Number(item.requestCount || 0) + ' 次 · ' +
                Number(item.inputTokens || 0).toLocaleString() + ' 入 / ' +
                Number(item.outputTokens || 0).toLocaleString() + ' 出 tokens · ¥' +
                Number(item.costCny || 0).toFixed(4) + '</div></div></div>').join('')
        : '<div class="empty" style="padding:14px">暂无用量记录</div>';
      openModal(
        '<h3>AI 用量与成本</h3>' +
        '<div class="kb-busy-banner" style="margin-bottom:12px">' +
          '今日 tokens：' + Number(usage.todayTokens || 0).toLocaleString() +
          ' / 预算 ' + Number(usage.dailyTokenBudget || 0).toLocaleString() +
          ' · 本月成本：¥' + Number(usage.monthCostCny || 0).toFixed(2) +
          ' / 预算 ¥' + Number(usage.monthlyCostBudgetCny || 0).toFixed(2) +
          (usage.dailyBudgetExceeded || usage.monthlyBudgetExceeded ? ' · <b>已超预算</b>' : '') +
        '</div>' +
        '<div class="kb-list" style="max-height:380px">' + items + '</div>' +
        '<div class="modal-actions"><button class="btn-soft" data-action="open-kb-manager">返回知识库</button>' +
          '<button class="btn-soft" data-action="modal-close">关闭</button></div>'
      );
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function submitKbSearch(form) {
    const input = form.querySelector('input[name="query"]');
    const query = input ? input.value.trim() : '';
    if (!query) {
      toast('请输入检索内容');
      return;
    }
    const box = $('#kbSearchResults');
    if (box) box.innerHTML = '<div class="kb-hint">检索中…</div>';
    try {
      const citations = await window.HCApi.request('/ai/kbs/' + form.dataset.kb + '/search-test', {
        method: 'POST', body: { query }
      });
      if (!box) return;
      box.innerHTML = (citations || []).length
        ? citations.map((citation, index) =>
            '<div class="kb-citation"><div class="kb-citation-head">[' + (index + 1) + '] ' +
              esc(citation.title || '知识库') +
              (citation.pageNo ? ' · 第 ' + citation.pageNo + ' 页' : '') +
              (citation.score == null ? '' : ' · ' + Number(citation.score).toFixed(3)) + '</div>' +
              '<div class="kb-citation-text">' + esc(citation.snippet || '') + '</div></div>').join('')
        : '<div class="kb-hint">没有命中内容</div>';
    } catch (e) {
      if (box) box.innerHTML = '<div class="kb-hint">' + esc(e.message || '检索失败') + '</div>';
    }
  }

  function settingsViewHtml() {
    const blackRows = state.blacklistUsers.map((entry) =>
      '<div class="blacklist-row"><div class="blacklist-left">' + avatarHtml(entry, 'sm') +
        '<span>' + esc(entry.name) + (entry.username ? ' (@' + esc(entry.username) + ')' : '') + '</span></div>' +
        '<button class="btn-soft" data-action="unblock-friend" data-friend="' + entry.id + '">解除</button></div>'
    ).join('');
    const canManageKb = state.me.role === 'ADMIN'
      || (state.contacts.groups || []).some((group) =>
        group.myRole === 'OWNER' || group.myRole === 'ADMIN');

    return '<div class="settings-view">' +
      '<header class="chat-head"><div class="chat-head-left">' +
        '<button class="icon-btn mobile-back" data-action="mobile-back" aria-label="返回">‹</button>' +
        '<div class="who"><div class="who-text"><div class="who-name">设置</div>' +
        '<div class="who-sub">账号、外观与连接状态</div></div></div></div></header>' +
      '<div class="settings-scroll"><div class="settings-inner">' +
        '<div class="profile-card">' + avatarHtml(state.me, 'lg') +
          '<div class="profile-info"><div class="profile-name">' + esc(state.me.name) + '</div>' +
            '<div class="profile-id">HelloChat ID: ' + esc(state.me.id) + ' · @' + esc(state.me.username) + '</div>' +
            '<div class="profile-sig">' + esc(state.me.signature || '这个人很懒，什么都没写') + '</div></div>' +
          '<div class="profile-actions">' +
            '<button class="btn-soft" data-action="edit-profile">编辑昵称</button>' +
            '<button class="btn-soft" data-action="edit-avatar">更换头像</button>' +
          '</div></div>' +

        '<div class="setting-card"><h4>在线状态</h4>' +
          '<div class="setting-row"><div><div class="setting-label">当前状态</div>' +
            '<div class="setting-sub">' + (state.me.presenceMode === 'BUSY' ? '忙碌：好友会看到忙碌标识' : '在线：正常接收消息和提醒') + '</div></div>' +
            '<button class="btn-soft" data-action="toggle-presence-mode">' +
              (state.me.presenceMode === 'BUSY' ? '切换为在线' : '切换为忙碌') + '</button></div>' +
        '</div>' +

        '<div class="setting-card"><h4>登录设备</h4>' +
          '<div class="setting-row"><div><div class="setting-label">设备与登录会话</div>' +
            '<div class="setting-sub">查看当前账号登录的设备，可让其他设备下线</div></div>' +
            '<button class="btn-soft" data-action="open-sessions">管理</button></div>' +
        '</div>' +

        (state.me.role === 'ADMIN'
          ? '<div class="setting-card"><h4>内容审核</h4>' +
            '<div class="setting-row"><div><div class="setting-label">朋友圈举报</div>' +
              '<div class="setting-sub">处理用户举报，可忽略或删除违规动态</div></div>' +
              '<button class="btn-soft" data-action="open-moment-reports">审核</button></div></div>'
          : '') +

        (canManageKb
          ? '<div class="setting-card"><h4>知识库管理</h4>' +
            '<div class="setting-row"><div><div class="setting-label">公共知识库 / 群知识库</div>' +
              '<div class="setting-sub">管理全局库、群库、文件夹和成员权限；个人资料请在 AI 对话的知识库入口管理</div></div>' +
              '<button class="btn-soft" data-action="open-kb-manager">管理</button></div></div>'
          : '') +

        '<div class="setting-card"><h4>消息</h4>' +
          '<div class="setting-row"><div><div class="setting-label">消息收藏</div>' +
            '<div class="setting-sub">查看收藏的文字、图片和文件消息</div></div>' +
            '<button class="btn-soft" data-action="open-favorites">查看</button></div>' +
        '</div>' +

        '<div class="setting-card"><h4>钱包</h4>' +
          '<div class="setting-row"><div><div class="setting-label">零钱余额</div>' +
            '<div class="setting-sub">演示钱包，用于红包收发测试</div></div>' +
            '<div id="walletBalance">' + esc(walletText()) + '</div></div>' +
          '<div class="setting-row"><div><div class="setting-label">演示充值</div>' +
            '<div class="setting-sub">生产环境应关闭，并接入真实支付</div></div>' +
            '<button class="btn-soft" data-action="recharge-wallet">充值</button></div>' +
        '</div>' +

        '<div class="setting-card"><h4>连接</h4>' +
          '<div class="setting-row"><div><div class="setting-label">实时连接</div>' +
            '<div class="setting-sub">' + esc(connectionLabel()) + '</div></div>' +
            '<button class="btn-soft" data-action="reconnect">重新连接</button></div>' +
        '</div>' +

        '<div class="setting-card"><h4>外观</h4>' +
          '<div class="setting-row"><div><div class="setting-label">深色模式</div><div class="setting-sub">跟随你的喜好切换界面主题</div></div>' +
            '<button class="btn-soft" data-action="theme">' + (state.theme === 'dark' ? '切换为浅色' : '切换为深色') + '</button></div>' +
          '<div class="setting-row"><div><div class="setting-label">消息通知</div><div class="setting-sub">新消息提醒（演示开关）</div></div>' +
            '<div class="switch ' + (state.settings.notifications ? 'on' : '') + '" data-action="toggle-notify"></div></div>' +
        '</div>' +

        '<div class="setting-card"><h4>隐私</h4>' +
          (blackRows || '<div class="setting-row"><div><div class="setting-label">黑名单</div><div class="setting-sub">暂无被拉黑的用户</div></div></div>') +
        '</div>' +

        '<div class="setting-card"><h4>数据</h4>' +
          '<div class="setting-row"><div><div class="setting-label">重置本地演示数据</div><div class="setting-sub">重置 AI 对话与头像，不影响账号、聊天和朋友圈</div></div>' +
            '<button class="btn-soft danger" data-action="reset-demo">重置</button></div>' +
        '</div>' +

        '<div class="setting-card"><h4>关于</h4>' +
          '<div class="setting-row"><div class="about-line">HelloChat M3.5 客户端<br>' +
            'Spring Boot 3 · MyBatis-Plus · MySQL · Redis · Netty WebSocket · Outbox<br>' +
            '当前：好友 / 单聊 / 群聊 / 朋友圈 / 红包 / 钱包 / 实时消息 / 离线同步 / 通知中心；音视频 M4，AI M5。' +
          '</div></div>' +
        '</div>' +

        '<button class="btn-danger-ghost" data-action="logout">退出登录</button>' +
        '<p style="text-align:center;font-size:10.5px;color:var(--muted);margin-top:14px">HelloChat · A learning-first IM project</p>' +
      '</div></div></div>';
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
    const chat = activeChat();
    const box = $('#messages');
    if (!chat || !box) return;
    box.innerHTML = messagesHtml(chat);
    box.scrollTop = box.scrollHeight;
  }

  function refreshMessagesPreservePosition() {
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

  function openMessageActions(chatId, messageId) {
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
    const expiredHint = isRecallExpired(message)
      ? '<div class="message-action-hint">超过 2 分钟的消息不能撤回</div>' : '';
    openModal('<h3>消息操作</h3>' +
      '<div class="message-preview">' +
        esc(message.recalled ? '消息已撤回' : messagePreviewText(message).slice(0, 120)) +
      '</div>' + expiredHint +
      '<div class="msg-action-grid">' + actions.join('') + '</div>' +
      '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">取消</button></div>');
  }

  function resetMessageSelection() {
    messageSelection.active = false;
    messageSelection.chatId = null;
    messageSelection.keys.clear();
    const view = $('#mainPanel .chat-view');
    if (view) view.classList.remove('selecting');
    const box = $('#messages');
    if (box) box.classList.remove('selecting');
    $$('.msg-row.selected').forEach((row) => row.classList.remove('selected'));
  }

  function syncMessageSelectionUi() {
    const chat = messageSelection.active ? findChatById(messageSelection.chatId) : null;
    const view = $('#mainPanel .chat-view');
    if (!messageSelection.active || !chat || !view) {
      if (view) view.classList.remove('selecting');
      const box = $('#messages');
      if (box) box.classList.remove('selecting');
      return;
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
    $$('.msg-select-bar [data-action="select-copy"], .msg-select-bar [data-action="select-delete"]')
      .forEach((button) => { button.disabled = messageSelection.keys.size === 0; });
  }

  function enterMessageSelection(chatId, key) {
    const chat = findChatById(chatId);
    if (!chat) return;
    closeModal();
    messageSelection.active = true;
    messageSelection.chatId = chat.id;
    messageSelection.keys.clear();
    if (key) messageSelection.keys.add(String(key));
    syncMessageSelectionUi();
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
      toast('这条消息没有可复制的文本');
      return;
    }
    const copied = await copyTextToClipboard(text);
    toast(copied ? '已复制' : '复制失败，请手动选择文本');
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
      toast('消息已删除');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteConversationForMe() {
    const chat = activeChat();
    if (!chat || !chat.server) {
      toast('该会话不支持删除');
      return;
    }
    if (!confirm('删除这个会话？会同步到当前账号的所有设备，以后有新消息会重新出现')) return;
    try {
      await window.HCApi.request('/conversations/' + chat.serverId, { method: 'DELETE' });
      handleConversationDeleted({ conversationId: chat.serverId });
      toast('会话已删除');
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
      openModal('<h3>消息收藏</h3>' +
        '<div class="favorite-list">' + rows + '</div>' +
        '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">关闭</button></div>');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteFavorite(favoriteId) {
    try {
      await window.HCApi.request('/favorites/' + favoriteId, { method: 'DELETE' });
      toast('收藏已删除');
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
      toast('已收藏');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function copySelectedMessages() {
    const messages = selectedMessages();
    const text = messages.map(messageCopyText).filter(Boolean).join('\n');
    if (!text) {
      toast('选中的消息没有可复制的文本');
      return;
    }
    const copied = await copyTextToClipboard(text);
    toast(copied ? '已复制 ' + messages.length + ' 条消息' : '复制失败，请手动选择文本');
  }

  async function deleteSelectedMessages() {
    const chat = messageSelection.active ? findChatById(messageSelection.chatId) : null;
    const messages = selectedMessages();
    if (!chat || !messages.length) {
      toast('请先选择消息');
      return;
    }
    if (!confirm('删除选中的 ' + messages.length +
        ' 条消息？会同步到当前账号的所有设备，不影响对方')) return;
    try {
      await persistServerDeletes(chat, messages);
      deleteMessagesLocally(chat, messages);
      resetMessageSelection();
      refreshMessages();
      renderListContent();
      toast('已删除 ' + messages.length + ' 条消息');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function handleMessagePointerDown(event) {
    if (messageSelection.active) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const row = event.target.closest ? event.target.closest('#messages .msg-row[data-msg-key]') : null;
    if (!row) return;
    clearMessageLongPress();
    const state = {
      row,
      startX: event.clientX,
      startY: event.clientY,
      pointerId: event.pointerId,
      triggered: false,
      timer: null,
      guard: null
    };
    state.timer = setTimeout(() => {
      if (messageLongPressState !== state) return;
      state.triggered = true;
      state.timer = null;
      // 手指还按着时先吞掉释放产生的 click，避免点穿到弹窗遮罩
      suppressMessageClickUntil = Number.MAX_SAFE_INTEGER;
      state.guard = setTimeout(() => {
        if (messageLongPressState === state) {
          messageLongPressState = null;
          suppressMessageClickUntil = Date.now() + 350;
        }
      }, 10000);
      if (navigator.vibrate) navigator.vibrate(12);
      openMessageActions(row.dataset.chat, row.dataset.msgKey);
    }, 520);
    messageLongPressState = state;
  }

  function handleMessagePointerMove(event) {
    const state = messageLongPressState;
    if (!state || (event.pointerId != null && state.pointerId != null
        && event.pointerId !== state.pointerId)) return;
    if (Math.abs(event.clientX - state.startX) > 10
        || Math.abs(event.clientY - state.startY) > 10) {
      clearMessageLongPress();
    }
  }

  function clearMessageLongPress() {
    const state = messageLongPressState;
    if (!state) return;
    if (state.timer) clearTimeout(state.timer);
    if (state.guard) clearTimeout(state.guard);
    if (state.triggered) suppressMessageClickUntil = Date.now() + 350;
    messageLongPressState = null;
  }

  function handleMessageContextMenu(event) {
    const row = event.target.closest ? event.target.closest('#messages .msg-row[data-msg-key]') : null;
    if (!row) return;
    event.preventDefault();
    clearMessageLongPress();
    if (messageSelection.active) return;
    openMessageActions(row.dataset.chat, row.dataset.msgKey);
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
      toast('原消息不在当前已加载的消息中');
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
      toast('已撤回');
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
    openModal('<h3>转发到</h3>' +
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
      toast('已转发给 ' + target.name);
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
      toast('群成员还没加载完成');
      return;
    }
    openModal('<h3>提醒谁</h3>' +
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

    if (chat.type === 'ai') {
      sendAiMessage(chat, text);
      return;
    }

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
      toast(e.message || '发送失败');
      if (isActiveChat(chat.id)) refreshMessages();
    }
  }

  function aiConversationById(id) {
    return aiConversations.find((item) => String(item.id) === String(id)) || null;
  }

  function currentAiConversation() {
    return aiConversationId ? aiConversationById(aiConversationId) : null;
  }

  function aiConversationTitle() {
    const conversation = currentAiConversation();
    return conversation && conversation.title ? conversation.title : 'AI 助手';
  }

  function formatAiMessageTime(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const now = new Date();
    const sameDay = date.getFullYear() === now.getFullYear()
      && date.getMonth() === now.getMonth()
      && date.getDate() === now.getDate();
    const time = date.toLocaleTimeString('zh-CN', {
      hour: '2-digit', minute: '2-digit', hour12: false
    });
    if (sameDay) return time;
    return String(date.getMonth() + 1).padStart(2, '0') + '-' +
      String(date.getDate()).padStart(2, '0') + ' ' + time;
  }

  function aiMessageRowHtml(message, isLastAssistant) {
    const role = message.role === 'user' ? 'user' : 'assistant';
    const roleLabel = role === 'user' ? '我' : 'AI';
    const timeValue = role === 'assistant'
      ? (message.completedAt || message.createdAt)
      : message.createdAt;
    const timeText = message.streaming ? '' : formatAiMessageTime(timeValue);
    const roleHtml = '<div class="ai-role"><span>' + roleLabel + '</span>' +
      (timeText ? '<span class="ai-msg-time" title="' + esc(String(timeValue || '')) + '">' +
        esc(timeText) + '</span>' : '') + '</div>';
    if (role === 'assistant' && message.thinking) {
      return '<div class="ai-msg assistant">' + roleHtml +
        '<div class="ai-bubble ai-thinking">正在思考' +
        '<span class="typing"><span></span><span></span><span></span></span></div></div>';
    }
    let content;
    if (role === 'assistant' && window.HCMarkdown) {
      content = window.HCMarkdown.render(message.content || '');
    } else {
      content = esc(message.content || '').replace(/\n/g, '<br>');
    }
    const fallback = message.modelAvailable === false
      ? '<div class="ai-fallback-tag">模型暂不可用，已返回降级提示</div>' : '';
    const stopped = message.stopped
      ? '<div class="ai-fallback-tag">已停止生成</div>' : '';
    let actions = '';
    if (role === 'assistant' && !message.thinking && !message.streaming) {
      const persisted = message.id && !String(message.id).startsWith('tmp_');
      const like = message.feedback === 'LIKE';
      const dislike = message.feedback === 'DISLIKE';
      actions = '<div class="ai-msg-actions">' +
        (persisted
          ? '<button type="button" class="ai-action' + (like ? ' active' : '') + '" ' +
              'data-action="ai-feedback" data-message-id="' + esc(String(message.id)) + '" ' +
              'data-feedback="LIKE" aria-pressed="' + (like ? 'true' : 'false') + '" ' +
              'title="回答有帮助">👍</button>' +
            '<button type="button" class="ai-action' + (dislike ? ' active' : '') + '" ' +
              'data-action="ai-feedback" data-message-id="' + esc(String(message.id)) + '" ' +
              'data-feedback="DISLIKE" aria-pressed="' + (dislike ? 'true' : 'false') + '" ' +
              'title="回答没帮助">👎</button>'
          : '') +
        (isLastAssistant
          ? '<button type="button" class="ai-action ai-action-text" data-action="ai-regenerate" ' +
              'title="重新生成回答"' + (aiRegenerating ? ' disabled' : '') + '>' +
              (aiRegenerating ? '生成中…' : '重新生成') + '</button>'
          : '') +
      '</div>';
    }
    return '<div class="ai-msg ' + role + '">' +
      roleHtml +
      '<div class="ai-bubble">' + content + fallback + stopped +
        citationHtml(message.citations) + '</div>' + actions + '</div>';
  }

  function aiEmptyHtml() {
    return '<div class="ai-empty">' +
      '<div class="ai-empty-icon">✦</div>' +
      '<h3>开始一个新的对话</h3>' +
      '<p>选择知识库后可以只在自己的资料里提问；每个对话独立记忆和范围。</p>' +
      '<div class="ai-suggestions">' +
        '<button type="button" class="ai-suggestion" data-action="ai-suggestion" ' +
          'data-prompt="帮我整理一份 408 考研的复习计划">整理 408 复习计划</button>' +
        '<button type="button" class="ai-suggestion" data-action="ai-suggestion" ' +
          'data-prompt="用三句话介绍一下 HelloChat 的架构">介绍 HelloChat 架构</button>' +
        '<button type="button" class="ai-suggestion" data-action="ai-suggestion" ' +
          'data-prompt="帮我把下面这段聊天整理成会议纪要：">整理会议纪要</button>' +
      '</div></div>';
  }

  function aiMessagesHtmlView() {
    if (aiMessagesLoading) {
      return '<div class="ai-list-loading"><span class="kb-spinner"></span>加载对话…</div>';
    }
    if (!aiMessages.length) return aiEmptyHtml();
    let lastAssistant = -1;
    for (let i = aiMessages.length - 1; i >= 0; i -= 1) {
      if (aiMessages[i].role === 'assistant') {
        lastAssistant = i;
        break;
      }
    }
    const older = aiHasEarlier
      ? '<div class="ai-load-older"><button type="button" class="btn-soft" ' +
        'data-action="load-older-ai"' + (aiLoadingEarlier ? ' disabled' : '') + '>' +
        (aiLoadingEarlier ? '加载中…' : '加载更早消息') + '</button></div>'
      : '';
    return older + aiMessages.map((message, index) =>
      aiMessageRowHtml(message, index === lastAssistant)).join('');
  }

  function aiViewHtml() {
    const conversation = currentAiConversation();
    const title = aiConversationTitle();
    const subtitle = conversation
      ? '独立记忆 · ' + esc(aiScopeLabel()) + ' · 流式回答'
      : '新对话 · 选择知识库后提问';
    return '<div class="chat-view ai-workspace">' +
      '<header class="chat-head">' +
        '<div class="chat-head-left">' +
          '<button class="icon-btn mobile-back" data-action="ai-back-to-list" aria-label="返回会话列表">‹</button>' +
          '<div class="who"><div class="who-text"><div class="who-name">' + esc(title) + '</div>' +
            '<div class="who-sub">' + subtitle + '</div></div></div>' +
        '</div>' +
        '<div class="chat-actions">' +
          (conversation
            ? '<button class="icon-btn" data-action="rename-ai-conversation" title="重命名对话">' +
              '<svg><use href="#i-edit"/></svg></button>' : '') +
          '<button class="icon-btn" data-action="open-ai-settings" title="AI 设置">' +
            '<svg><use href="#i-more"/></svg></button>' +
        '</div>' +
      '</header>' +
      '<div class="messages ai-messages" id="aiMessages">' + aiMessagesHtmlView() + '</div>' +
      '<div class="composer ai-composer">' +
        aiScopeRowHtml() +
        '<div class="composer-box">' +
          '<textarea id="aiInput" rows="1" maxlength="4000" ' +
            'placeholder="' + (aiSending || aiRegenerating
              ? (aiRegenerating ? '正在重新生成…' : 'AI 正在回答…')
              : '输入问题，Enter 发送 · Shift+Enter 换行') + '"' +
            (aiSending || aiRegenerating ? ' disabled' : '') + '></textarea>' +
          (aiSending
            ? '<button class="send-btn stop-btn" data-action="stop-ai" title="停止生成">' +
              '<span class="stop-square"></span></button>'
            : '<button class="send-btn" data-action="send-ai" title="发送"' +
              (aiRegenerating ? ' disabled' : '') +
              '><svg><use href="#i-send"/></svg></button>') +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderAiMessagesOnly(keepScroll) {
    const box = $('#aiMessages');
    if (!box) return;
    const previousHeight = box.scrollHeight;
    const previousTop = box.scrollTop;
    box.innerHTML = aiMessagesHtmlView();
    box.scrollTop = keepScroll
      ? box.scrollHeight - previousHeight + previousTop
      : box.scrollHeight;
  }

  async function loadAiConversations() {
    aiConversationsLoading = true;
    if (view === 'ai') render();
    try {
      aiConversations = await window.HCApi.request('/ai/conversations?limit=50') || [];
      if (aiConversationId && !aiConversationById(aiConversationId)) {
        aiConversationId = null;
        aiMessages = [];
        aiScope = null;
      }
      if (!aiConversationId && aiConversations.length) {
        aiConversationId = String(aiConversations[0].id);
        await loadAiConversationData(aiConversationId);
      } else if (aiConversationId) {
        await loadAiConversationData(aiConversationId);
      } else {
        aiMessages = [];
        aiScope = null;
      }
    } catch (e) {
      handleLoadError(e);
    } finally {
      aiConversationsLoading = false;
      if (view === 'ai') render();
    }
  }

  function aiMessageFromServer(message) {
    return {
      id: String(message.id),
      role: message.role,
      content: message.content || '',
      citations: message.citations || [],
      modelAvailable: message.modelAvailable !== false,
      createdAt: message.createdAt,
      feedback: message.feedback || null,
      completedAt: message.role === 'assistant' ? message.createdAt : null,
      stopped: false,
      thinking: false
    };
  }

  async function loadAiConversationData(conversationId) {
    aiMessagesLoading = true;
    aiHasEarlier = false;
    aiLoadingEarlier = false;
    const [messages, scope] = await Promise.all([
      // 多取一条用于判断是否还有更早消息；界面只展示最近 50 条。
      window.HCApi.request('/ai/conversations/' + encodeURIComponent(conversationId) + '/messages?limit=51'),
      window.HCApi.request('/ai/chat/scope?sessionId=' + encodeURIComponent(conversationId))
        .catch(() => null)
    ]);
    const items = messages || [];
    aiHasEarlier = items.length > 50;
    aiMessages = (items.length > 50 ? items.slice(items.length - 50) : items)
      .map(aiMessageFromServer);
    aiScope = scope || null;
    aiMessagesLoading = false;
  }

  async function loadEarlierAiMessages() {
    if (aiLoadingEarlier || !aiHasEarlier || !aiConversationId || !aiMessages.length) return;
    const beforeId = aiMessages[0].id;
    if (!/^\d+$/.test(String(beforeId))) return;
    aiLoadingEarlier = true;
    renderAiMessagesOnly(true);
    try {
      const items = await window.HCApi.request('/ai/conversations/' +
        encodeURIComponent(aiConversationId) + '/messages?limit=51&beforeId=' +
        encodeURIComponent(beforeId)) || [];
      const seen = new Set(aiMessages.map((message) => String(message.id)));
      const older = items.map(aiMessageFromServer)
        .filter((message) => !seen.has(String(message.id)));
      aiMessages = older.concat(aiMessages);
      aiHasEarlier = items.length > 50;
      aiLoadingEarlier = false;
      renderAiMessagesOnly(true);
    } catch (e) {
      aiLoadingEarlier = false;
      renderAiMessagesOnly(true);
      handleLoadError(e);
    }
  }

  async function openAiConversation(conversationId) {
    aiConversationId = String(conversationId);
    mobileContentOpen = true;
    aiMessagesLoading = true;
    aiScope = null;
    if (view === 'ai') render();
    try {
      await loadAiConversationData(aiConversationId);
    } catch (e) {
      handleLoadError(e);
      aiMessages = [];
    } finally {
      aiMessagesLoading = false;
      if (view === 'ai') render();
    }
  }

  function newAiConversation() {
    view = 'ai';
    aiConversationId = null;
    aiMessages = [];
    aiScope = null;
    aiMessagesLoading = false;
    aiSending = false;
    aiRegenerating = false;
    aiHasEarlier = false;
    aiLoadingEarlier = false;
    mobileContentOpen = true;
    listQuery = '';
    render();
    const input = $('#aiInput');
    if (input) input.focus();
  }

  async function ensureAiConversation() {
    if (aiConversationId) return aiConversationId;
    const created = await window.HCApi.request('/ai/conversations', {
      method: 'POST', body: { title: '新对话' }
    });
    aiConversationId = String(created.id);
    const exists = aiConversations.some((item) => String(item.id) === aiConversationId);
    if (!exists) aiConversations.unshift(created);
    aiScope = null;
    renderListContent();
    return aiConversationId;
  }

  async function refreshAiConversationList() {
    try {
      const list = await window.HCApi.request('/ai/conversations?limit=50') || [];
      aiConversations = list;
      if (aiConversationId && !aiConversationById(aiConversationId)) {
        aiConversationId = null;
      }
      if (view === 'ai') {
        renderListContent();
        render();
      }
    } catch (e) {
      // 列表刷新失败不打断当前回答
    }
  }

  function aiSuggestion(text) {
    const input = $('#aiInput');
    if (!input) return;
    input.value = text;
    input.focus();
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  }

  async function sendAiMessageView() {
    if (aiSending || aiRegenerating) return;
    const input = $('#aiInput');
    const text = input ? input.value.trim() : '';
    if (!text) return;
    if (text.length > 4000) {
      toast('消息不能超过 4000 字');
      return;
    }
    let conversationId;
    try {
      conversationId = await ensureAiConversation();
      if (!aiScope) {
        await refreshAiScope();
      }
    } catch (e) {
      handleLoadError(e);
      return;
    }
    aiSending = true;
    if (input) input.value = '';
    aiMessages.push({
      id: 'tmp_u_' + Date.now().toString(36), role: 'user',
      content: text, citations: [], modelAvailable: true, createdAt: new Date().toISOString()
    });
    const assistant = {
      id: 'tmp_a_' + Date.now().toString(36), role: 'assistant', content: '',
      citations: [], modelAvailable: true, createdAt: new Date().toISOString(),
      feedback: null, thinking: true, streaming: true
    };
    aiMessages.push(assistant);
    renderAiMessagesOnly();
    renderMain();
    const controller = new AbortController();
    aiStreamController = controller;
    let completed = false;
    let aborted = false;
    let renderTimer = null;
    const scheduleRender = () => {
      if (renderTimer) return;
      renderTimer = setTimeout(() => {
        renderTimer = null;
        renderAiMessagesOnly();
      }, 60);
    };
    let streamError = '';
    try {
      const clientRequestId = 'ai_' + Date.now().toString(36) + '_' +
        Math.random().toString(36).slice(2, 10);
      await window.HCApi.streamRequest('/ai/chat/stream', {
        sessionId: conversationId,
        clientRequestId,
        message: text
      }, (event, data) => {
        if (event === 'meta') {
          assistant.citations = (data && data.citations) || [];
        } else if (event === 'delta') {
          assistant.thinking = false;
          assistant.content += (data && data.content) || '';
          scheduleRender();
        } else if (event === 'done') {
          completed = true;
          assistant.completedAt = new Date().toISOString();
          if (data && data.messageId) {
            assistant.id = String(data.messageId);
          }
        } else if (event === 'error') {
          streamError = (data && data.message) || 'AI 生成失败';
        }
      }, { signal: controller.signal });
    } catch (e) {
      if (e && e.name === 'AbortError') {
        aborted = true;
      } else {
        streamError = e.message || 'AI 生成失败';
      }
    } finally {
      if (renderTimer) {
        clearTimeout(renderTimer);
        renderTimer = null;
      }
      if (aiStreamController === controller) aiStreamController = null;
      assistant.thinking = false;
      assistant.streaming = false;
      if (!assistant.completedAt) assistant.completedAt = new Date().toISOString();
      const stopped = (controller.stopped || aborted) && !completed;
      if (stopped) {
        assistant.stopped = Boolean(assistant.content);
        if (!assistant.content) {
          const index = aiMessages.indexOf(assistant);
          if (index >= 0) aiMessages.splice(index, 1);
        }
      } else if (streamError) {
        assistant.content = assistant.content || ('AI 生成失败：' + streamError);
        assistant.modelAvailable = false;
        toast(streamError);
      } else if (!assistant.content) {
        assistant.content = 'AI 没有返回内容，请稍后重试。';
        assistant.modelAvailable = false;
      }
      aiSending = false;
      renderMain();
      await refreshAiConversationList();
    }
  }

  function stopAiGeneration() {
    if (!aiStreamController) return;
    const controller = aiStreamController;
    const conversationId = aiConversationId;
    if (conversationId) {
      // 先通知后端取消，再断开本地 SSE；即使后端未及时收到，断开也会触发取消。
      window.HCApi.request('/ai/chat/cancel?sessionId=' + encodeURIComponent(conversationId), {
        method: 'POST'
      }).catch(() => null);
    }
    controller.stopped = true;
    controller.abort();
  }

  async function setAiFeedback(messageId, feedback) {
    if (!aiConversationId) return;
    const message = aiMessages.find((item) => String(item.id) === String(messageId));
    if (!message) return;
    const next = message.feedback === feedback ? 'NONE' : feedback;
    try {
      const updated = await window.HCApi.request('/ai/conversations/' +
        encodeURIComponent(aiConversationId) + '/messages/' +
        encodeURIComponent(String(messageId)) + '/feedback', {
        method: 'POST',
        body: { feedback: next }
      });
      message.feedback = updated && updated.feedback ? updated.feedback : null;
      renderAiMessagesOnly(true);
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function regenerateAiAnswer() {
    if (aiSending || aiRegenerating || !aiConversationId) return;
    const lastAssistant = [...aiMessages].reverse()
      .find((message) => message.role === 'assistant' && !message.thinking);
    if (!lastAssistant) return;
    aiRegenerating = true;
    renderMain();
    try {
      const result = await window.HCApi.request('/ai/conversations/' +
        encodeURIComponent(aiConversationId) + '/regenerate', { method: 'POST' });
      lastAssistant.id = result.messageId ? String(result.messageId) : lastAssistant.id;
      lastAssistant.content = result.answer || '';
      lastAssistant.citations = result.citations || [];
      lastAssistant.modelAvailable = result.modelAvailable !== false;
      lastAssistant.feedback = null;
      lastAssistant.completedAt = new Date().toISOString();
      lastAssistant.stopped = false;
      toast('已重新生成');
    } catch (e) {
      handleLoadError(e);
    } finally {
      aiRegenerating = false;
      renderMain();
      await refreshAiConversationList();
    }
  }

  function openAiConversationMenu(conversationId) {
    const conversation = aiConversationById(conversationId);
    if (!conversation) return;
    openModal(
      '<h3>对话操作</h3>' +
      '<div class="kb-hint" style="margin-bottom:12px">' + esc(conversation.title || '新对话') + '</div>' +
      '<div class="modal-actions">' +
        '<button class="btn-soft" type="button" data-action="rename-ai-conversation" ' +
          'data-conv="' + esc(conversationId) + '">重命名</button>' +
        '<button class="btn-soft danger" type="button" data-action="delete-ai-conversation" ' +
          'data-conv="' + esc(conversationId) + '">删除</button>' +
        '<button class="btn-soft" type="button" data-action="modal-close">取消</button>' +
      '</div>'
    );
  }

  async function renameAiConversation(conversationId) {
    const id = conversationId || aiConversationId;
    const conversation = aiConversationById(id);
    if (!conversation) return;
    const title = prompt('重命名对话', conversation.title || '新对话');
    if (!title || !title.trim() || title.trim() === conversation.title) return;
    try {
      const updated = await window.HCApi.request('/ai/conversations/' + encodeURIComponent(id), {
        method: 'PATCH', body: { title: title.trim() }
      });
      aiConversations = aiConversations.map((item) =>
        String(item.id) === String(id) ? Object.assign({}, item, updated) : item);
      closeModal();
      render();
      toast('对话已重命名');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteAiConversation(conversationId) {
    const id = conversationId || aiConversationId;
    const conversation = aiConversationById(id);
    if (!conversation) return;
    if (!confirm('删除对话「' + (conversation.title || '新对话') + '」及其历史消息？')) return;
    try {
      await window.HCApi.request('/ai/conversations/' + encodeURIComponent(id), { method: 'DELETE' });
      aiConversations = aiConversations.filter((item) => String(item.id) !== String(id));
      closeModal();
      if (String(aiConversationId) === String(id)) {
        aiConversationId = null;
        aiMessages = [];
        aiScope = null;
        if (aiConversations.length) {
          await openAiConversation(aiConversations[0].id);
          return;
        }
      }
      render();
      toast('对话已删除');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function aiBackToList() {
    mobileContentOpen = false;
    render();
  }

  async function refreshAiHistory() {
    try {
      const data = await window.HCApi.request('/ai/history?sessionId=default');
      const turns = (data && data.turns) || [];
      if (!turns.length) return;
      local.aiMessages = turns.map((turn, index) => ({
        id: 'ai_hist_' + index,
        self: turn.role === 'user',
        type: 'text',
        text: turn.content || '',
        time: formatTime(turn.createdAt)
      }));
      saveLocal();
    } catch (e) {
      // AI 未启用/网络失败时保留本地演示消息
    }
  }

  async function refreshAiScope() {
    if (!aiConversationId) {
      aiScope = null;
      return null;
    }
    if (aiScopeLoading) return aiScope;
    aiScopeLoading = true;
    try {
      aiScope = await window.HCApi.request('/ai/chat/scope?sessionId=' +
        encodeURIComponent(aiConversationId));
    } catch (e) {
      aiScope = null;
    } finally {
      aiScopeLoading = false;
      if (view === 'ai') renderMain();
    }
    return aiScope;
  }

  async function openAiSettings() {
    let status = null;
    let quota = null;
    try {
      [status, quota] = await Promise.all([
        window.HCApi.request('/ai/status'),
        window.HCApi.request('/ai/quota').catch(() => null)
      ]);
    } catch (e) {
      // 状态读取失败不影响打开设置
    }
    const admin = state.me && state.me.role === 'ADMIN';
    const conversation = currentAiConversation();
    openModal(
      '<h3>AI 设置</h3>' +
      '<div class="setting-card"><h4>运行状态</h4>' +
        '<div class="setting-row"><div class="setting-label">当前模型</div>' +
          '<div>' + esc(status && status.model ? status.model : '未知') + '</div></div>' +
        '<div class="setting-row"><div class="setting-label">知识库 RAG</div>' +
          '<div>' + (status && status.ragReady ? '已就绪' : '未就绪') + '</div></div>' +
        '<div class="setting-row"><div class="setting-label">检索范围</div>' +
          '<div>' + esc(aiScopeLabel()) + '</div></div>' +
        '<div class="setting-row"><div class="setting-label">今日额度</div>' +
          '<div>' + (quota && Number(quota.limit) > 0
            ? Number(quota.used || 0).toLocaleString() + ' / ' +
              Number(quota.limit).toLocaleString() + ' tokens'
            : '不限额') + '</div></div>' +
      '</div>' +
      '<div class="setting-card"><h4>对话</h4>' +
        '<div class="setting-row"><div class="setting-label">当前对话</div>' +
          '<div>' + esc(conversation ? (conversation.title || '新对话') : '尚未创建对话') + '</div></div>' +
        '<div class="setting-row"><div class="setting-label">说明</div>' +
          '<div>清空后 AI 不再记得本次上下文，历史消息会被删除</div></div>' +
        '<div class="modal-actions">' +
          '<button class="btn-soft" type="button" data-action="export-ai-chat">导出对话</button>' +
          '<button class="btn-soft danger" type="button" data-action="clear-ai-chat">清空对话</button>' +
          (admin ? '<button class="btn-soft" type="button" data-action="open-kb-usage">AI 用量</button>' : '') +
          '<button class="btn-soft" type="button" data-action="modal-close">关闭</button>' +
        '</div>' +
      '</div>'
    );
  }

  function exportAiChat() {
    const lines = [];
    for (const message of aiMessages || []) {
      if (message.thinking || !message.content) continue;
      lines.push((message.role === 'user' ? '我' : 'AI') + ': ' + message.content);
      if (Array.isArray(message.citations) && message.citations.length) {
        lines.push('参考资料: ' + message.citations.map((citation) =>
          (citation.folderPath ? citation.folderPath + ' / ' : '') +
          (citation.title || '知识库')).join('；'));
      }
    }
    if (!lines.length) {
      toast('当前没有可导出的对话');
      return;
    }
    const blob = new Blob([lines.join('\n\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'hellochat-ai-chat.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('对话已导出');
  }

  async function clearAiChat() {
    if (!aiConversationId) {
      toast('当前还没有对话');
      return;
    }
    if (aiSending) {
      toast('请先停止生成，再清空对话');
      return;
    }
    if (!confirm('清空当前 AI 对话？AI 将不再记得本次上下文。')) return;
    try {
      await window.HCApi.request('/ai/conversations/' +
        encodeURIComponent(aiConversationId) + '/messages', { method: 'DELETE' });
      aiMessages = [];
      aiHasEarlier = false;
      aiLoadingEarlier = false;
      const conversation = currentAiConversation();
      if (conversation) {
        conversation.preview = null;
        conversation.lastMessageAt = null;
      }
      closeModal();
      render();
      toast('AI 对话已清空');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function sendAiMessage(chat, text) {
    local.aiMessages.push({ id: uid('ai'), self: true, type: 'text', text, time: timeNow() });
    const assistant = {
      id: uid('ai'), self: false, type: 'text', text: '', time: timeNow(),
      thinking: true, streaming: true, citations: []
    };
    local.aiMessages.push(assistant);
    saveLocal();
    refreshMessages();
    renderListContent();

    let timer = null;
    let received = false;
    let streamError = '';
    const scheduleRender = () => {
      if (timer || !isActiveChat(chat.id)) return;
      timer = setTimeout(() => {
        timer = null;
        refreshMessages();
      }, 60);
    };
    const finish = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      assistant.streaming = false;
      assistant.thinking = false;
      saveLocal();
      if (isActiveChat(chat.id)) {
        refreshMessages();
        renderListContent();
      } else {
        chat.unread = (chat.unread || 0) + 1;
        renderListContent();
      }
    };

    try {
      await window.HCApi.streamRequest('/ai/chat/stream', {
        sessionId: 'default', message: text
      }, (event, data) => {
        if (event === 'meta') {
          assistant.citations = (data && data.citations) || [];
        } else if (event === 'delta') {
          received = true;
          assistant.thinking = false;
          assistant.text += (data && data.content) || '';
          scheduleRender();
        } else if (event === 'done') {
          assistant.streaming = false;
        } else if (event === 'error') {
          streamError = (data && data.message) || 'AI 生成失败';
        }
      });
      if (streamError) throw new Error(streamError);
      if (!received && !assistant.text) {
        throw new Error('流式响应为空');
      }
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      finish();
    } catch (e) {
      if (window.HCApi.isAuthError(e)) {
        handleLoadError(e);
        return;
      }
      if (!received) {
        // 浏览器/代理不支持 SSE 时回退到同步接口
        try {
          const response = await window.HCApi.request('/ai/chat', {
            method: 'POST',
            body: { sessionId: 'default', message: text }
          });
          assistant.text = response.answer || 'AI 没有返回内容';
          assistant.citations = response.citations || [];
          finish();
          return;
        } catch (fallbackError) {
          e = fallbackError;
        }
      }
      assistant.text = assistant.text || ('AI 请求失败：' + (e.message || '请稍后重试'));
      assistant.streaming = false;
      finish();
    }
  }

  function showTyping(chat) {
    const box = $('#messages');
    if (!box || $('#typingRow')) return;
    const row = document.createElement('div');
    row.className = 'msg-row';
    row.id = 'typingRow';
    row.innerHTML = avatarHtml(chat) + '<div class="typing"><span></span><span></span><span></span></div>';
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
  }

  function removeTyping() {
    const row = $('#typingRow');
    if (row) row.remove();
  }

  function aiAnswer(question) {
    const q = question || '';
    if (/红包|lua|超发|并发/.test(q)) {
      return '红包防超发可以分四层：\n1. 发红包时用 Redis Lua 原子扣减库存；\n2. 领取时 Lua 校验「已领过 + 库存 > 0」并原子扣减；\n3. 通过 Kafka 异步落库，消费端按红包 ID + 用户 ID 幂等；\n4. 定时对账任务校验 Redis 与 DB 的金额/个数。\n这样既能抗高并发，又能保证最终一致。';
    }
    if (/mcp|工具|tool/i.test(q)) {
      return '当前演示环境模拟接入了 3 个 MCP Server：\n• web-search —— 联网搜索\n• knowledge-base —— 企业知识库检索\n• calendar —— 日程与提醒\n正式版会把 MCP 调用链做成可观测的 Agent 工具调用面板。';
    }
    if (/知识库|rag|检索|文档/i.test(q)) {
      return '知识库检索采用 RAG 流程：文档解析 → 切片 → 向量化 → 混合检索（BM25 + 向量）→ Rerank。\n演示中我检索到《HelloChat 架构手册 v2》的 3 个片段，其中最相关的是「消息可靠性与多级 ACK」。';
    }
    if (/skill|技能/i.test(q)) {
      return '目前已加载 skills：\n• 消息总结 —— 长会话一键摘要\n• 代码评审 —— 对发送的代码片段做 review\n• 会议纪要 —— 从群聊记录生成待办\n你可以在聊天里直接说「总结一下最近的群聊」。';
    }
    if (/冷热|离线|消息存储/i.test(q)) {
      return '冷热数据分离的思路：\n• 近 7 天消息写入 Redis（List/ZSet），保证低延迟读取；\n• 同时异步写入 MySQL 做全量持久化；\n• 更早的历史消息只查 MySQL，按会话 + 序号分页；\n• 离线消息按用户维度维护增量序列，登录后补偿拉取。';
    }
    if (/语音|视频|通话|webrtc/i.test(q)) {
      return '语音/视频通话规划基于 WebRTC：信令走 WebSocket，媒体层规划 SFU。原型阶段先做了呼叫界面，后续会接入真实媒体流。';
    }
    if (/你好|hi|hello/i.test(q)) {
      return '你好呀 👋 我是 HelloChat AI。你可以问我技术方案、让我检索知识库，或者体验一下 MCP 工具调用。';
    }
    return '我理解你的问题了。我可以围绕 IM 架构、消息可靠性、红包并发、Agent（MCP / 知识库 / skills）展开回答。\n你也可以试试：「消息的冷热数据怎么分离？」';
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
      toast(kind === 'IMAGE' ? '图片不能超过 5MB' : '文件不能超过 20MB');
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
      openModal(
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
    openModal(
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
      toast('金额或个数不合法');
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
    toast('红包已发出（演示）');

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
      toast('金额或个数不合法（每个红包至少 1 分）');
      return;
    }
    if (state.wallet.loaded && totalAmountCents > state.wallet.balanceCents) {
      toast('钱包余额不足，请先充值');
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
      toast('红包已发出 🧧');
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
      openModal(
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
        toast('红包已被领取 ' + (packet.claimedCount || 0) + '/' + packet.count);
        return;
      }
      if (packet.claimed) {
        toast('这个红包你已经领过啦');
        return;
      }
      const share = Math.max(0.01, (packet.amount / packet.count) * (0.6 + Math.random() * 1.1));
      const amount = Math.min(share, packet.amount).toFixed(2);
      packet.claimed = true;
      packet.claimedCount = Math.min(packet.count, (packet.claimedCount || 0) + 1);
      chat.messages.push({ id: uid('ai'), type: 'system', time: timeNow(), text: '你领取了 HelloChat AI 的红包' });
      saveLocal();
      refreshMessages();
      toast('🧧 抢到 ¥' + amount + '，已存入零钱（演示）');
      return;
    }

    if (!packet.packetId) {
      toast('红包信息缺失，请刷新后重试');
      return;
    }
    if (message.self) {
      await showRedPacketDetail(packet.packetId);
      return;
    }
    if (packet.claimed) {
      toast('你已经领取过该红包');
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
      toast(claim.alreadyClaimed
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
            toast('你已经领取过 ¥' + (Number(detail.myAmountCents) / 100).toFixed(2));
            return;
          }
          if (detail.status === 'EXPIRED') {
            toast('红包已过期');
            return;
          }
          if (Number(detail.remainCount) === 0) {
            toast('红包已被领完');
            return;
          }
        } catch (ignored) { /* fall through */ }
      }
      toast(e.message || '领取失败');
    }
  }

  /* ---------------- 群聊操作 ---------------- */
  function openCreateGroupModal() {
    const friends = state.contacts.friends;
    if (!friends.length) {
      toast('先添加好友，再发起群聊');
      return;
    }
    openModal(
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
    if (!name) { toast('请填写群名称'); return; }
    if (!memberIds.length) { toast('请至少选择一位成员'); return; }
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
      toast('群聊「' + name + '」创建成功');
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
    else toast('群聊同步失败，请稍后重试');
  }

  function currentGroupChat() {
    const chat = activeChat();
    return chat && chat.type === 'group' && chat.groupId ? chat : null;
  }

  async function editGroupNotice() {
    const chat = currentGroupChat();
    if (!chat) return;
    if (chat.myRole !== 'OWNER' && chat.myRole !== 'ADMIN') {
      toast('需要群主或管理员权限');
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
      toast('群公告已更新');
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
      toast('没有可邀请的好友');
      return;
    }
    openModal(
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
      toast('请选择要邀请的成员');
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
      toast('成员已加入群聊');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function leaveGroup() {
    const chat = currentGroupChat();
    if (!chat) return;
    if (chat.myRole === 'OWNER') {
      toast('请先转让群主后再退群');
      return;
    }
    if (!confirm('确定退出群聊「' + chat.name + '」吗？')) return;
    try {
      await window.HCApi.request('/groups/' + chat.groupId + '/members/' + state.me.id, { method: 'DELETE' });
      detailOpen = false;
      await Promise.all([refreshConversations(), refreshContacts()]);
      render();
      toast('已退出群聊');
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
      toast('群主已转让');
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
      detailOpen = false;
      removeChatLocally(chat.id);
      await Promise.all([refreshConversations(), refreshContacts()]);
      render();
      toast('群聊已解散');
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
        toast('群头像已更新');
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
      toast('请输入 2-500 之间的整数');
      return;
    }
    try {
      const detail = await window.HCApi.request('/groups/' + chat.groupId, {
        method: 'PATCH', body: { maxMembers }
      });
      applyGroupDetailToChat(chat, detail);
      renderDetail();
      toast('群成员上限已更新');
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
      toast('已移除成员');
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
      toast(role === 'ADMIN' ? '已设为管理员' : '已取消管理员');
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
      toast(next === 'APPROVAL' ? '已开启入群审批' : '已关闭入群审批');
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
      toast(next ? '已开启全员禁言' : '已关闭全员禁言');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function openMuteMemberModal(userId) {
    const chat = currentGroupChat();
    if (!chat) return;
    const member = (chat.members || []).find((item) => String(item.id) === String(userId));
    if (!member) return;
    openModal('<h3>禁言 ' + esc(member.name) + '</h3>' +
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
      toast('已禁言该成员');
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
      toast('已解除禁言');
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
      openModal('<h3>邀请加入「' + esc(chat.name) + '」</h3>' +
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
    const done = () => toast('邀请链接已复制');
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
      openModal('<h3>入群申请</h3>' + rows +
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
      toast(decision === 'approve' ? '已通过申请' : '已拒绝申请');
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
      window.history.replaceState({}, '', url.pathname + (url.search || '') + url.hash);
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
      openModal('<h3>群聊邀请</h3>' +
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
      toast(e.message || '邀请链接无效');
    }
  }

  async function joinGroupByInvite(code) {
    try {
      const result = await window.HCApi.request(
        '/groups/invites/' + encodeURIComponent(code) + '/join',
        { method: 'POST', body: {} });
      closeModal();
      if (result.result === 'PENDING') {
        toast('入群申请已提交，等待管理员审批');
        return;
      }
      await Promise.all([refreshConversations(), refreshContacts()]);
      await openGroupByConversation(result.conversationId);
      toast('已加入群聊');
    } catch (e) {
      handleLoadError(e);
    }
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
      toast(black ? '已移出黑名单' : '已加入黑名单');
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
      if (String(selectedContactId) === String(friendId)) selectedContactId = null;
      await Promise.all([refreshContacts(), refreshConversations()]);
      render();
      toast('已删除好友');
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
      toast('备注已更新');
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
      toast(friend.starred ? '已取消星标' : '已设为星标');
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
      openModal('<h3>好友分组/标签 · ' + esc(friend.name) + '</h3>' +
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
      toast('标签名称不能为空');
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
      toast('标签已删除');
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
      toast('标签已保存');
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
      openModal('<h3>登录设备</h3><div class="favorite-list">' + rows + '</div>' +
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
      toast('设备已下线');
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
      if (view === 'settings') render();
      toast(state.me.presenceMode === 'BUSY' ? '已切换为忙碌' : '已切换为在线');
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
      toast('已添加好友');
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
      toast('已拒绝好友申请');
    } catch (e) {
      handleLoadError(e);
    }
  }

  /* ---------------- 弹窗 ---------------- */
  function openModal(html) {
    const root = $('#modalRoot');
    root.classList.remove('hidden');
    root.innerHTML = '<div class="modal">' + html + '</div>';
  }

  function closeModal() {
    if (kbPollTimer) {
      clearTimeout(kbPollTimer);
      kbPollTimer = null;
    }
    const root = $('#modalRoot');
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  function openRequestsModal() {
    const requests = state.contacts.requests;
    openModal(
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
    openModal(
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
      toast('好友申请已发送');
    } catch (e) {
      handleLoadError(e);
    }
  }

  /* ---------------- 找好友 / 跳转 ---------------- */
  function go(nextView) {
    resetMessageSelection();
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
      loadAiConversations().catch((e) => handleLoadError(e));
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
      refreshMoments().catch((e) => handleLoadError(e));
    }
  }

  function openChat(id) {
    const chat = state.chats.find((item) => item.id === id);
    if (!chat) return;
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
  }

  function selectContact(id) {
    selectedContactId = id;
    view = 'contacts';
    mobileContentOpen = true;
    render();
  }

  /* ---------------- 朋友圈 ---------------- */
  async function uploadMomentImages(input) {
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    const remaining = 9 - momentImageUrls.length;
    if (remaining <= 0) {
      toast('最多只能上传 9 张图片');
      return;
    }
    momentUploading = true;
    render();
    try {
      for (const file of files.slice(0, remaining)) {
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
          toast('仅支持 JPG / PNG / WEBP / GIF');
          continue;
        }
        if (file.size > 5 * 1024 * 1024) {
          toast('单张图片不能超过 5MB');
          continue;
        }
        const form = new FormData();
        form.append('file', file);
        form.append('purpose', 'MOMENT_IMAGE');
        const uploaded = await window.HCApi.request('/files/upload', {
          method: 'POST', body: form
        });
        momentImageUrls.push(new URL(uploaded.url, window.location.origin).href);
        render();
      }
    } catch (e) {
      handleLoadError(e);
    } finally {
      momentUploading = false;
      render();
    }
  }

  function removeMomentImage(index) {
    if (index >= 0 && index < momentImageUrls.length) {
      momentImageUrls.splice(index, 1);
      render();
    }
  }

  async function publishMoment() {
    const text = momentDraft.trim();
    if (!text && !momentImageUrls.length) {
      toast('写点什么或添加图片再发布吧');
      return;
    }
    if (momentUploading) {
      toast('图片还在上传，请稍候');
      return;
    }
    const visibility = momentVisibility || 'FRIENDS';
    if (visibility === 'PARTIAL' && !momentAudienceIds.size) {
      toast('部分可见需要选择至少一位好友');
      return;
    }
    try {
      await window.HCApi.request('/moments', {
        method: 'POST',
        body: {
          content: text,
          visibility,
          images: momentImageUrls.slice(),
          visibleUserIds: visibility === 'PARTIAL' ? Array.from(momentAudienceIds) : []
        }
      });
      momentDraft = '';
      momentImageUrls = [];
      momentAudienceIds = new Set();
      momentVisibility = 'FRIENDS';
      await refreshMoments();
      render();
      toast('已发布到朋友圈');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function searchMoments(keyword) {
    const query = String(keyword || '').trim();
    if (!query) {
      momentSearchActive = false;
      momentSearchResults = [];
      momentSearchQuery = '';
      render();
      return;
    }
    try {
      const data = await window.HCApi.request('/moments/search?q=' +
        encodeURIComponent(query) + '&limit=30');
      momentSearchQuery = query;
      momentSearchResults = (data.moments || []).map(mapMoment);
      momentSearchActive = true;
      render();
    } catch (e) {
      handleLoadError(e);
    }
  }

  function clearMomentSearch() {
    momentSearchActive = false;
    momentSearchResults = [];
    momentSearchQuery = '';
    render();
  }

  async function openMomentReports() {
    try {
      const reports = await window.HCApi.request('/moments/reports?status=0&limit=100');
      const rows = (reports || []).length
        ? reports.map((report) =>
            '<div class="favorite-row"><div class="favorite-main">' +
              '<div class="favorite-meta">举报人 ' +
                esc((report.reporter && (report.reporter.nickname || report.reporter.username)) || '用户') +
                ' · 作者 ' + esc((report.author && (report.author.nickname || report.author.username)) || '用户') +
                ' · ' + esc(formatListTime(report.createdAt)) + '</div>' +
              '<div class="favorite-text">' + esc(report.content || '[图片动态]') + '</div>' +
              '<div class="kb-hint">原因：' + esc(report.reason || '') + '</div>' +
            '</div><div class="member-actions">' +
              '<button class="btn-soft" data-action="handle-moment-report" data-report="' + report.id +
                '" data-decision="DISMISS">忽略</button>' +
              '<button class="btn-soft danger" data-action="handle-moment-report" data-report="' + report.id +
                '" data-decision="DELETE">删除动态</button>' +
            '</div></div>').join('')
        : '<div class="empty" style="padding:18px">暂无待处理举报</div>';
      openModal('<h3>朋友圈举报审核</h3><div class="favorite-list">' + rows + '</div>' +
        '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">关闭</button></div>');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function handleMomentReport(reportId, decision) {
    if (decision === 'DELETE' && !confirm('确认删除被举报的动态？')) return;
    try {
      await window.HCApi.request('/moments/reports/' + reportId + '/handle', {
        method: 'POST', body: { action: decision }
      });
      toast(decision === 'DELETE' ? '动态已删除' : '举报已忽略');
      await refreshMoments();
      await openMomentReports();
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function reportMoment(id) {
    const reason = prompt('举报原因', '不良内容');
    if (reason === null) return;
    const text = reason.trim();
    if (!text) {
      toast('请填写举报原因');
      return;
    }
    try {
      await window.HCApi.request('/moments/' + id + '/report', {
        method: 'POST', body: { reason: text }
      });
      toast('举报已提交');
    } catch (e) {
      toast(e.message || '举报失败');
    }
  }

  function findMomentById(id) {
    return state.moments.find((item) => String(item.id) === String(id))
      || momentSearchResults.find((item) => String(item.id) === String(id))
      || null;
  }

  async function toggleMomentLike(id) {
    const moment = findMomentById(id);
    if (!moment) return;
    try {
      const result = await window.HCApi.request('/moments/' + id + '/like', { method: 'POST' });
      moment.liked = Boolean(result.liked);
      moment.likeCount = Number(result.likeCount || 0);
      if (moment.liked) {
        if (!moment.likes.includes(state.me.name)) moment.likes.push(state.me.name);
      } else {
        moment.likes = moment.likes.filter((name) => name !== state.me.name);
      }
      render();
    } catch (e) {
      handleLoadError(e);
    }
  }

  function focusCommentInput(momentId) {
    const form = $('#commentForm_' + momentId);
    if (!form) return;
    form.classList.remove('hidden');
    resetMomentReply(momentId);
    const input = form.querySelector('input[name="content"]');
    if (input) {
      input.focus();
      form.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  function startMomentReply(momentId, parentId, userId, name) {
    const form = $('#commentForm_' + momentId);
    if (!form) return;
    form.classList.remove('hidden');
    form.dataset.parentId = parentId || '';
    form.dataset.replyToUserId = userId || '';
    form.dataset.replyToName = name || '';
    const hint = $('#replyHint_' + momentId);
    if (hint) {
      const target = hint.querySelector('.reply-target');
      if (target) target.textContent = '回复 ' + name;
      hint.classList.remove('hidden');
    }
    const input = form.querySelector('input[name="content"]');
    if (input) {
      input.placeholder = '回复 ' + name + '…';
      input.focus();
    }
    form.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function resetMomentReply(momentId) {
    const form = $('#commentForm_' + momentId);
    if (!form) return;
    delete form.dataset.parentId;
    delete form.dataset.replyToUserId;
    delete form.dataset.replyToName;
    const hint = $('#replyHint_' + momentId);
    if (hint) hint.classList.add('hidden');
    const input = form.querySelector('input[name="content"]');
    if (input) input.placeholder = '写评论…';
  }

  function cancelMomentReply(momentId) {
    resetMomentReply(momentId);
    const form = $('#commentForm_' + momentId);
    if (form) form.classList.add('hidden');
  }

  async function submitMomentComment(form) {
    const momentId = form.id.replace('commentForm_', '');
    const input = form.querySelector('input[name="content"]');
    const content = input ? input.value.trim() : '';
    if (!content) {
      toast('请输入评论内容');
      return;
    }
    const body = { content };
    const wasReply = Boolean(form.dataset.parentId);
    // Snowflake ID 超出 Number 安全整数范围，必须按字符串提交
    if (form.dataset.parentId) body.parentId = form.dataset.parentId;
    if (form.dataset.replyToUserId) body.replyToUserId = form.dataset.replyToUserId;
    try {
      await window.HCApi.request('/moments/' + momentId + '/comments', {
        method: 'POST', body
      });
      form.reset();
      cancelMomentReply(momentId);
      await refreshMoments();
      toast(wasReply ? '回复已发布' : '评论已发布');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function imageDownloadName(url, blobType) {
    let name = 'hellochat-image';
    try {
      const parsed = new URL(url, window.location.href);
      const key = parsed.searchParams.get('key') || parsed.pathname;
      const raw = key.split('/').pop() || '';
      const safe = raw.replace(/[^\w.\-]/g, '_').replace(/^\.+/, '');
      if (safe) name = safe;
    } catch (e) {
      // 使用默认文件名
    }
    if (!/\.[a-z0-9]{2,5}$/i.test(name)) {
      const subtype = String(blobType || '').split('/')[1] || 'png';
      const type = subtype.split('+')[0].replace(/[^a-z0-9]/gi, '') || 'png';
      const ext = type === 'jpeg' ? 'jpg' : type;
      name += '.' + ext;
    }
    return name;
  }

  async function downloadImage(url) {
    if (!url) return;
    try {
      const response = await fetch(url, { credentials: 'same-origin' });
      if (!response.ok) throw new Error('download failed');
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = imageDownloadName(url, blob.type);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      toast('图片已开始下载');
    } catch (e) {
      // fetch 不可用时交给浏览器按下载属性处理
      const link = document.createElement('a');
      link.href = url;
      link.download = imageDownloadName(url, '');
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast('已开始下载');
    }
  }

  function openImagePreview(url) {
    if (!url) return;
    openModal(
      '<h3>图片预览</h3>' +
      '<div class="image-preview-wrap"><img class="image-preview" src="' + esc(url) + '" alt=""></div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn-soft" data-action="download-image" data-url="' +
          esc(url) + '">下载</button>' +
        '<button type="button" class="btn-soft" data-action="modal-close">关闭</button>' +
      '</div>'
    );
  }

  async function deleteMomentComment(momentId, commentId) {
    const moment = findMomentById(momentId);
    const comment = moment && (moment.comments || []).find(
      (item) => String(item.id) === String(commentId));
    if (!comment) return;
    const topLevel = !comment.parentId;
    if (!confirm(topLevel ? '删除这条评论及其回复？' : '删除这条回复？')) return;
    try {
      await window.HCApi.request(
        '/moments/' + momentId + '/comments/' + commentId, { method: 'DELETE' });
      await refreshMoments();
      toast('评论已删除');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteMoment(id) {
    if (!confirm('确定删除这条朋友圈吗？')) return;
    try {
      await window.HCApi.request('/moments/' + id, { method: 'DELETE' });
      momentSearchResults = momentSearchResults.filter((item) => String(item.id) !== String(id));
      await refreshMoments();
      toast('已删除');
    } catch (e) {
      handleLoadError(e);
    }
  }

  /* ---------------- 通话（演示） ---------------- */
  function clearCallTimers() {
    if (callTimer) { clearInterval(callTimer); callTimer = null; }
    if (callTimeout) { clearTimeout(callTimeout); callTimeout = null; }
  }

  function openCall(mode, target) {
    if (!target) return;
    const root = $('#callRoot');
    clearCallTimers();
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

  function closeCall() {
    clearCallTimers();
    const root = $('#callRoot');
    if (!root) return;
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  /* ---------------- 表情 ---------------- */
  function showEmojiPop() {
    const pop = $('#emojiPop');
    pop.classList.remove('hidden');
    pop.innerHTML = '<div class="emoji-grid">' + EMOJIS.map((emoji) =>
      '<button class="emoji-cell" data-action="insert-emoji" data-emoji="' + emoji + '">' + emoji + '</button>').join('') + '</div>';
  }

  function hideEmojiPop() {
    $('#emojiPop').classList.add('hidden');
  }

  function insertEmoji(emoji) {
    const input = $('#msgInput');
    if (!input) return;
    const start = input.selectionStart == null ? input.value.length : input.selectionStart;
    const end = input.selectionEnd == null ? input.value.length : input.selectionEnd;
    input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
    input.focus();
    input.selectionStart = input.selectionEnd = start + emoji.length;
    emojiOpen = false;
    hideEmojiPop();
  }

  /* ---------------- Toast ---------------- */
  function toast(message) {
    const root = $('#toastRoot');
    const element = document.createElement('div');
    element.className = 'toast';
    element.textContent = message;
    root.appendChild(element);
    setTimeout(() => {
      element.classList.add('out');
      setTimeout(() => element.remove(), 280);
    }, 2300);
  }

  /* ---------------- 事件处理 ---------------- */
  function handleClick(event) {
    const target = event.target;

    if (Date.now() < suppressMessageClickUntil
        && (target.id === 'modalRoot' || target.closest('#messages'))) {
      event.preventDefault();
      event.stopPropagation();
      return;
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
    if (emojiOpen && !target.closest('#emojiPop') && !target.closest('[data-action="tool-emoji"]')) {
      emojiOpen = false;
      hideEmojiPop();
    }

    const element = target.closest('[data-action]');
    if (!element) return;

    switch (element.dataset.action) {
      case 'nav':
        go(element.dataset.view);
        break;
      case 'mobile-back':
        if (messageSelection.active) {
          resetMessageSelection();
          break;
        }
        if (view === 'settings' || view === 'moments') {
          go('chats');
          break;
        }
        if (view === 'ai' && mobileContentOpen) {
          mobileContentOpen = false;
          render();
          break;
        }
        mobileContentOpen = false;
        detailOpen = false;
        render();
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
        emojiOpen = !emojiOpen;
        if (emojiOpen) showEmojiPop(); else hideEmojiPop();
        break;
      case 'insert-emoji':
        insertEmoji(element.dataset.emoji);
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
        openMessageActions(element.dataset.chat, element.dataset.msg);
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
        resetMessageSelection();
        break;
      case 'select-copy':
        copySelectedMessages();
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
        detailOpen = !detailOpen;
        render();
        break;
      case 'close-detail':
        detailOpen = false;
        render();
        break;
      case 'call': {
        const chat = activeChat();
        if (chat) openCall(element.dataset.mode, chat);
        break;
      }
      case 'call-friend': {
        const friend = state.contacts.friends.find((item) => String(item.id) === String(element.dataset.friend));
        if (friend) openCall(element.dataset.mode, friend);
        break;
      }
      case 'hangup':
        closeCall();
        break;
      case 'list-action':
        if (view === 'ai') newAiConversation();
        else if (view === 'contacts') openAddFriendModal();
        else openCreateGroupModal();
        break;
      case 'add-friend':
        openAddFriendModal();
        break;
      case 'create-group':
        openCreateGroupModal();
        break;
      case 'open-group':
        openGroupByConversation(element.dataset.conversation);
        break;
      case 'open-notifications':
        openNotifications();
        break;
      case 'group-edit-notice':
        editGroupNotice();
        break;
      case 'group-edit-avatar':
        editGroupAvatar();
        break;
      case 'group-edit-max':
        editGroupMaxMembers();
        break;
      case 'group-transfer-owner':
        transferGroupOwner(element.dataset.userId);
        break;
      case 'group-dissolve':
        dissolveGroup();
        break;
      case 'group-add-members':
        openAddGroupMembersModal();
        break;
      case 'group-leave':
        leaveGroup();
        break;
      case 'group-kick':
        kickGroupMember(element.dataset.userId);
        break;
      case 'group-set-role':
        setGroupRole(element.dataset.userId, element.dataset.role);
        break;
      case 'group-toggle-join-mode':
        toggleGroupJoinMode();
        break;
      case 'group-toggle-mute-all':
        toggleGroupMuteAll();
        break;
      case 'group-mute-member':
        openMuteMemberModal(element.dataset.userId);
        break;
      case 'group-mute-confirm': {
        const select = $('#muteDuration');
        muteGroupMember(element.dataset.userId, select ? select.value : 3600);
        break;
      }
      case 'group-unmute-member':
        unmuteGroupMember(element.dataset.userId);
        break;
      case 'group-invite':
        openGroupInviteModal();
        break;
      case 'copy-invite':
        copyInviteLink(element.dataset.url);
        break;
      case 'group-join-requests':
        openJoinRequestsModal();
        break;
      case 'review-join-request':
        reviewJoinRequest(element.dataset.group, element.dataset.request, element.dataset.decision);
        break;
      case 'join-invite':
        joinGroupByInvite(element.dataset.code);
        break;
      case 'open-requests':
        openRequestsModal();
        break;
      case 'accept-request':
        acceptRequest(element.dataset.request);
        break;
      case 'reject-request':
        rejectRequest(element.dataset.request);
        break;
      case 'send-friend-request':
        sendFriendRequest(element.dataset.userId, element);
        break;
      case 'chat-with-contact':
        chatWithContact(element.dataset.friend);
        break;
      case 'blacklist-contact':
      case 'unblock-friend':
        toggleBlacklist(element.dataset.friend);
        break;
      case 'delete-friend':
        deleteFriend(element.dataset.friend);
        break;
      case 'set-remark':
        setFriendRemark(element.dataset.friend);
        break;
      case 'toggle-friend-star':
        toggleFriendStar(element.dataset.friend);
        break;
      case 'manage-friend-tags':
        manageFriendTags(element.dataset.friend);
        break;
      case 'create-friend-tag':
        createFriendTag(element.dataset.friend);
        break;
      case 'delete-friend-tag':
        deleteFriendTag(element.dataset.tag, element.dataset.friend);
        break;
      case 'toggle-presence-mode':
        togglePresenceMode();
        break;
      case 'open-sessions':
        openSessions();
        break;
      case 'revoke-session':
        revokeSession(element.dataset.id);
        break;
      case 'like-moment':
        toggleMomentLike(element.dataset.moment);
        break;
      case 'comment-moment':
        focusCommentInput(element.dataset.moment);
        break;
      case 'delete-moment':
        deleteMoment(element.dataset.moment);
        break;
      case 'report-moment':
        reportMoment(element.dataset.moment);
        break;
      case 'reply-comment':
        startMomentReply(element.dataset.moment, element.dataset.parent,
          element.dataset.user, element.dataset.name);
        break;
      case 'delete-comment':
        deleteMomentComment(element.dataset.moment, element.dataset.comment);
        break;
      case 'cancel-reply':
        cancelMomentReply(element.dataset.moment);
        break;
      case 'preview-image':
        openImagePreview(element.dataset.url);
        break;
      case 'load-more-moments':
        refreshMoments(true).catch((e) => handleLoadError(e));
        break;
      case 'clear-moment-search':
        clearMomentSearch();
        break;
      case 'open-moment-reports':
        openMomentReports();
        break;
      case 'handle-moment-report':
        handleMomentReport(element.dataset.report, element.dataset.decision);
        break;
      case 'reload-moments':
        refreshMoments().catch((e) => handleLoadError(e));
        break;
      case 'remove-moment-image':
        removeMomentImage(Number(element.dataset.index));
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
        openKbManager();
        break;
      case 'open-kb-scope':
        openKbScopePicker();
        break;
      case 'reset-kb-scope':
        resetAiScope();
        break;
      case 'open-knowledge':
        closeModal();
        openKnowledgeView();
        break;
      case 'knowledge-back':
        view = 'ai';
        mobileContentOpen = true;
        render();
        break;
      case 'open-ai-settings':
        openAiSettings();
        break;
      case 'open-ai-conversation':
        openAiConversation(element.dataset.conv).catch((e) => handleLoadError(e));
        break;
      case 'new-ai-conversation':
        newAiConversation();
        break;
      case 'ai-conv-menu':
        openAiConversationMenu(element.dataset.conv);
        break;
      case 'rename-ai-conversation':
        renameAiConversation(element.dataset.conv);
        break;
      case 'delete-ai-conversation':
        deleteAiConversation(element.dataset.conv);
        break;
      case 'ai-back-to-list':
        aiBackToList();
        break;
      case 'send-ai':
        sendAiMessageView();
        break;
      case 'stop-ai':
        stopAiGeneration();
        break;
      case 'load-older-ai':
        loadEarlierAiMessages();
        break;
      case 'ai-feedback':
        setAiFeedback(element.dataset.messageId, element.dataset.feedback);
        break;
      case 'ai-regenerate':
        regenerateAiAnswer();
        break;
      case 'toggle-citation': {
        const citation = element.closest('.ai-citation');
        if (citation) citation.classList.toggle('open');
        break;
      }
      case 'ai-suggestion':
        aiSuggestion(element.dataset.prompt || '');
        break;
      case 'export-ai-chat':
        exportAiChat();
        break;
      case 'clear-ai-chat':
        clearAiChat();
        break;
      case 'open-kb':
        if (view === 'knowledge') {
          loadKnowledgeKb(element.dataset.kb).catch((e) => handleLoadError(e));
        } else {
          openKbDetail(element.dataset.kb, element.dataset.name);
        }
        break;
      case 'delete-kb':
        deleteKnowledgeBase(element.dataset.kb, element.dataset.name);
        break;
      case 'kb-folder-open':
        openKbFolder(element.dataset.folder);
        break;
      case 'kb-folder-create':
        createKbFolder();
        break;
      case 'kb-folder-rename':
        renameKbFolder(element.dataset.folder, element.dataset.name);
        break;
      case 'kb-folder-delete':
        deleteKbFolder(element.dataset.folder, element.dataset.name);
        break;
      case 'kb-doc-move':
        openKbDocMove(element.dataset.kb, element.dataset.doc, element.dataset.name);
        break;
      case 'kb-doc-delete':
        deleteKbDocument(element.dataset.kb, element.dataset.doc);
        break;
      case 'kb-doc-reindex':
        reindexKbDocument(element.dataset.kb, element.dataset.doc);
        break;
      case 'kb-doc-chunks':
        openKbChunks(element.dataset.kb, element.dataset.doc);
        break;
      case 'kb-doc-versions':
        openKbVersions(element.dataset.kb, element.dataset.doc, element.dataset.name);
        break;
      case 'restore-kb-version':
        restoreKbVersion(element.dataset.kb, element.dataset.doc, Number(element.dataset.version));
        break;
      case 'open-kb-acl':
        openKbAcl(element.dataset.kb, element.dataset.name);
        break;
      case 'revoke-kb-acl':
        revokeKbAcl(element.dataset.kb, element.dataset.user);
        break;
      case 'open-kb-usage':
        openKbUsage();
        break;
      case 'edit-profile':
        editProfile();
        break;
      case 'edit-avatar':
        editAvatar();
        break;
      case 'reset-demo':
        resetDemo();
        break;
      case 'logout':
        logout();
        break;
      case 'reconnect':
        if (WsClientExists()) {
          wsClient.reconnect();
          toast('正在重新连接…');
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

  async function editProfile() {
    const name = prompt('输入新的昵称', state.me.name);
    if (name === null) return;
    const nickname = name.trim();
    if (!nickname) {
      toast('昵称不能为空');
      return;
    }
    try {
      const me = await window.HCApi.request('/users/me', {
        method: 'PATCH', body: { nickname }
      });
      server.me = me;
      applyMe(me);
      render();
      toast('昵称已更新');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function editAvatar() {
    const emoji = prompt('输入一个 emoji 作为头像', state.me.emoji);
    if (!emoji || !emoji.trim()) return;
    local.meEmoji = emoji.trim().slice(0, 4);
    saveLocal();
    state.me.emoji = local.meEmoji;
    render();
    toast('头像已更新（本地）');
  }

  async function resetDemo() {
    if (!confirm('确定重置本地演示数据吗？AI 对话与头像会恢复默认，不影响账号、聊天和朋友圈。')) return;
    local.aiMessages = defaultAiMessages();
    const aiChat = state.chats.find((item) => item.type === 'ai');
    if (aiChat) aiChat.messages = local.aiMessages;
    local.meEmoji = '🐳';
    local.notifications = true;
    saveLocal();
    state.me.emoji = local.meEmoji;
    state.settings.notifications = true;
    await refreshConversations().catch(() => {});
    render();
    toast('本地演示数据已重置');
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
      if (keyword) searchUsers(keyword);
      return;
    }
    if (form.id === 'redPacketForm') {
      submitRedPacket(form);
      return;
    }
    if (form.id === 'createGroupForm') {
      submitCreateGroup(form);
      return;
    }
    if (form.id === 'addGroupMembersForm') {
      submitAddGroupMembers(form);
      return;
    }
    if (form.id === 'momentForm') {
      publishMoment();
      return;
    }
    if (form.id === 'momentSearchForm') {
      const query = new FormData(form).get('q');
      searchMoments(query);
      return;
    }
    if (form.id === 'friendTagsForm') {
      submitFriendTags(form);
      return;
    }
    if (form.id === 'kbCreateForm') {
      createKnowledgeBase(form);
      return;
    }
    if (form.id === 'kbUploadForm') {
      submitKbUpload(form);
      return;
    }
    if (form.id === 'kbSearchForm') {
      submitKbSearch(form);
      return;
    }
    if (form.id === 'kbScopeForm') {
      saveAiScope(form);
      return;
    }
    if (form.id === 'kbMoveDocForm') {
      submitKbMove(form);
      return;
    }
    if (form.id === 'kbVersionForm') {
      submitKbVersion(form);
      return;
    }
    if (form.id === 'kbAclForm') {
      grantKbAcl(form);
      return;
    }
    if (form.id.startsWith('commentForm_')) {
      submitMomentComment(form);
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
      momentDraft = element.value;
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
      loadKnowledgeKb(element.value).catch((e) => handleLoadError(e));
      return;
    }
    if (element && element.id === 'momentImageInput') {
      uploadMomentImages(element);
      return;
    }
    if (element && element.id === 'momentVisibility') {
      momentVisibility = element.value;
      const audience = $('#momentPartialAudience');
      if (audience) audience.classList.toggle('hidden', momentVisibility !== 'PARTIAL');
      return;
    }
    if (element && element.name === 'momentAudience') {
      const id = String(element.value);
      if (element.checked) momentAudienceIds.add(id);
      else momentAudienceIds.delete(id);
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
        sendAiMessageView();
      }
    }
    if (event.key === 'Escape') {
      if (!$('#modalRoot').classList.contains('hidden')) closeModal();
      else if (messageSelection.active) resetMessageSelection();
      if (!$('#callRoot').classList.contains('hidden')) closeCall();
    }
  }

  /* ---------------- 初始化 ---------------- */
  document.addEventListener('click', handleClick);
  document.addEventListener('pointerdown', handleMessagePointerDown, { passive: true });
  document.addEventListener('pointermove', handleMessagePointerMove, { passive: true });
  document.addEventListener('pointerup', clearMessageLongPress, { passive: true });
  document.addEventListener('pointercancel', clearMessageLongPress, { passive: true });
  document.addEventListener('contextmenu', handleMessageContextMenu);
  document.addEventListener('submit', handleSubmit);
  document.addEventListener('input', handleInput);
  document.addEventListener('change', handleChange);
  document.addEventListener('keydown', handleKeydown);
  ['click', 'keydown', 'input', 'touchstart', 'mousemove'].forEach((eventName) => {
    document.addEventListener(eventName, markActivity, { passive: true });
  });
  window.addEventListener('scroll', markActivity, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      markActivity();
      revalidateSession();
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
      scheduleTokenRefresh();
      if (wsClient) wsClient.reconnect();
    }
  });

  captureInviteCode();
  applyTheme();
  if (window.HCApi.hasSession()) {
    restoreSession();
    render();
  } else {
    render();
  }
})();
