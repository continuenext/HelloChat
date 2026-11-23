/* =========================================================
   HelloChat 原型逻辑（纯前端 / 内存 + localStorage 模拟）
   ========================================================= */
(() => {
  'use strict';

  const STORE_KEY = 'hellochat_demo_v2';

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

  /* ======================= 默认演示数据 ======================= */
  function defaultState() {
    const G = {
      blue: grad('#5b8cff', '#8b5cf6'),
      orange: grad('#f59e0b', '#f97316'),
      green: grad('#10b981', '#059669'),
      red: grad('#fb7185', '#f43f5e'),
      sky: grad('#0ea5e9', '#6366f1'),
      purple: grad('#8b5cf6', '#d946ef'),
      teal: grad('#14b8a6', '#0ea5e9'),
      rose: grad('#f43f5e', '#fb7185'),
      slate: grad('#64748b', '#334155'),
      amber: grad('#fbbf24', '#f59e0b')
    };

    const productMembers = [
      { name: '陈子昂', emoji: '陈', color: G.purple, role: '群主' },
      { name: '林小雨', emoji: '林', color: G.orange },
      { name: '王教授', emoji: '王', color: G.slate },
      { name: '小北', emoji: '🐳', color: G.blue },
      { name: '赵一鸣', emoji: '赵', color: G.teal },
      { name: '孙悦', emoji: '孙', color: G.rose },
      { name: '周可', emoji: '周', color: G.sky },
      { name: '吴桐', emoji: '吴', color: G.green },
      { name: '郑凯', emoji: '郑', color: G.amber },
      { name: '李然', emoji: '李', color: G.blue },
      { name: '方圆', emoji: '方', color: G.orange },
      { name: '许知', emoji: '许', color: G.purple }
    ];

    const familyMembers = [
      { name: '妈妈', emoji: '妈', color: G.rose },
      { name: '爸爸', emoji: '爸', color: G.slate },
      { name: '姐姐', emoji: '姐', color: G.orange },
      { name: '小北', emoji: '🐳', color: G.blue }
    ];

    return {
      version: 2,
      loggedIn: false,
      theme: 'light',
      me: {
        name: '小北',
        id: 'hello_001',
        emoji: '🐳',
        color: G.blue,
        signature: '正在学习分布式系统与 AI Agent…'
      },
      activeChat: 'c_ai',
      settings: { notifications: true },
      blacklist: [],
      chats: [
        {
          id: 'c_ai', type: 'ai', name: 'HelloChat AI', emoji: '🤖', color: G.sky,
          online: true, unread: 0, pinned: true, lastTime: '10:02',
          messages: [
            {
              id: 'ai1', self: false, type: 'text', time: '10:02',
              text: '你好，我是 HelloChat AI 助手 👋\n我可以调用 MCP 工具、检索知识库、使用 skills，也记得我们的对话。\n\n试试问我：「红包怎么防止超发？」'
            }
          ]
        },
        {
          id: 'c_linxiaoyu', type: 'friend', name: '林小雨', emoji: '林', color: G.orange,
          online: true, unread: 1, lastTime: '10:24',
          messages: [
            { id: 'lx1', self: false, type: 'text', time: '10:18', text: 'HelloChat 的原型出来了吗？我想第一时间看看 👀' },
            { id: 'lx2', self: true, type: 'text', time: '10:20', status: '已读', text: '正在做，今天就能在浏览器里打开' },
            { id: 'lx3', self: false, type: 'text', time: '10:24', text: '太好了！记得把朋友圈和语音通话也做上～' }
          ]
        },
        {
          id: 'c_group_product', type: 'group', name: '产品讨论组', emoji: '💡', color: G.green,
          unread: 2, lastTime: '10:30',
          notice: '本周五 20:00 线上评审，请各位准备好自己模块的设计稿。',
          members: productMembers,
          messages: [
            { id: 'pg0', type: 'system', time: '09:50', text: '陈子昂 邀请 王教授 加入了群聊' },
            { id: 'pg1', self: false, type: 'text', sender: '陈子昂', time: '10:05', text: '消息可靠性方案我倾向于：客户端本地序号 + 服务端 ACK + 离线补偿。' },
            { id: 'pg2', self: false, type: 'text', sender: '林小雨', time: '10:12', text: '同意。红包那块用 Redis Lua 保证原子性，Kafka 异步落库。' },
            {
              id: 'pg3', self: false, type: 'redpacket', sender: '陈子昂', time: '10:20',
              packet: { blessing: '恭喜发财，大吉大利', amount: 88, count: 8, type: 'lucky', claimed: false, claimedCount: 3 }
            },
            { id: 'pg4', self: false, type: 'text', sender: '王教授', time: '10:30', text: '周五评审前，大家把各自模块的时序图画出来。' }
          ]
        },
        {
          id: 'c_chenziang', type: 'friend', name: '陈子昂', emoji: '陈', color: G.purple,
          online: true, unread: 0, lastTime: '昨天',
          messages: [
            { id: 'cz1', self: true, type: 'text', time: '昨天 21:12', status: '已读', text: 'ACK 机制那块，你之前说的多级确认具体怎么分层？' },
            { id: 'cz2', self: false, type: 'text', time: '昨天 21:15', text: '客户端本地 ACK → 服务端持久化 ACK → 接收方送达 ACK，三段都要幂等。' },
            { id: 'cz3', self: true, type: 'text', time: '昨天 21:18', status: '已读', text: '收到，我先画个时序图' }
          ]
        },
        {
          id: 'c_family', type: 'group', name: '家庭群', emoji: '🏠', color: G.red,
          unread: 0, lastTime: '昨天',
          notice: '周末家庭聚餐，别迟到～',
          members: familyMembers,
          messages: [
            { id: 'fm1', self: false, type: 'text', sender: '妈妈', time: '昨天 19:02', text: '周末回来吃饭吗？' },
            { id: 'fm2', self: true, type: 'text', time: '昨天 19:05', status: '已读', text: '回！想吃红烧肉 😋' },
            { id: 'fm3', self: false, type: 'text', sender: '姐姐', time: '昨天 19:10', text: '我带蛋糕 🍰' }
          ]
        },
        {
          id: 'c_wang', type: 'friend', name: '王教授', emoji: '王', color: G.slate,
          online: false, unread: 0, lastTime: '11月22日',
          messages: [
            { id: 'wj1', self: false, type: 'text', time: '11月22日', text: '论文修改意见我发你邮箱了，重点看第三章的论证结构。' },
            { id: 'wj2', self: true, type: 'text', time: '11月22日', status: '已读', text: '好的教授，我今晚改完发给您。' }
          ]
        }
      ],
      contacts: {
        friends: [
          { id: 'f_lin', name: '林小雨', emoji: '林', color: G.orange, region: '浙江 杭州', signature: '产品设计师 / 咖啡续命中', online: true, chatId: 'c_linxiaoyu' },
          { id: 'f_chen', name: '陈子昂', emoji: '陈', color: G.purple, region: '北京', signature: '后端工程师 / Kafka 爱好者', online: true, chatId: 'c_chenziang' },
          { id: 'f_wang', name: '王教授', emoji: '王', color: G.slate, region: '上海', signature: '分布式系统研究者 / 博士生导师', online: false, chatId: 'c_wang' },
          { id: 'f_zhao', name: '赵一鸣', emoji: '赵', color: G.teal, region: '广东 深圳', signature: '后端开发 / 正在准备面试', online: true },
          { id: 'f_sun', name: '孙悦', emoji: '孙', color: G.rose, region: '四川 成都', signature: '测试工程师 / 爱猫人士', online: false },
          { id: 'f_zhou', name: '周可', emoji: '周', color: G.sky, region: '上海', signature: '前端工程师 / Vue 爱好者', online: true },
          { id: 'f_wu', name: '吴桐', emoji: '吴', color: G.green, region: '北京', signature: '产品经理 / 咖啡因依赖', online: false },
          { id: 'f_zheng', name: '郑凯', emoji: '郑', color: G.amber, region: '广东 广州', signature: '运维工程师 / Kubernetes', online: true }
        ],
        requests: [
          { id: 'r_he', name: '何嘉', emoji: '何', color: G.teal, message: '一起交流 IM 架构设计', time: '今天' },
          { id: 'r_su', name: '苏晴', emoji: '苏', color: G.rose, message: '我是产品讨论组的苏晴，加个好友', time: '今天' }
        ]
      },
      moments: [
        {
          id: 'mo1', author: { name: '林小雨', emoji: '林', color: G.orange }, time: '10 分钟前',
          text: '周末去了趟美术馆，光影和配色都太美了 ✨',
          images: [ { grad: grad('#f59e0b', '#ec4899'), emoji: '🎨' }, { grad: grad('#0ea5e9', '#8b5cf6'), emoji: '🖼️' } ],
          likes: ['小北', '陈子昂'], liked: true,
          comments: [ { name: '陈子昂', text: '下次带我一个' }, { name: '林小雨', text: '好呀~' } ]
        },
        {
          id: 'mo2', author: { name: '陈子昂', emoji: '陈', color: G.purple }, time: '1 小时前',
          text: 'Kafka 的 rebalance 又给我上了一课：消费者组扩容时，分区再平衡期间一定要处理好幂等。',
          images: [], likes: ['林小雨'], liked: false, comments: []
        },
        {
          id: 'mo3', author: { name: '王教授', emoji: '王', color: G.slate }, time: '昨天',
          text: '推荐一本分布式系统的经典：《Designing Data-Intensive Applications》，第三章讲存储引擎的部分值得反复读。',
          images: [ { grad: grad('#334155', '#0f172a'), emoji: '📚' } ],
          likes: ['小北', '林小雨'], liked: true,
          comments: [ { name: '小北', text: '已加入书单 📖' } ]
        },
        {
          id: 'mo4', author: { name: '小北', emoji: '🐳', color: G.blue }, time: '昨天',
          text: 'HelloChat 原型今天开始动工 🚀 目标：企业级 IM + Agent 能力。',
          images: [], likes: ['林小雨', '陈子昂'], liked: false, comments: []
        }
      ]
    };
  }

  /* ======================= 状态 ======================= */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.version !== 2) return defaultState();
      return parsed;
    } catch (e) {
      return defaultState();
    }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }

  let state = loadState();
  let view = 'chats';
  let listQuery = '';
  let selectedContactId = null;
  let detailOpen = false;
  let loginMode = 'login';
  let emojiOpen = false;
  let momentDraft = '';
  let callTimer = null;
  let callTimeout = null;

  const meEntity = () => ({ name: state.me.name, emoji: state.me.emoji, color: state.me.color });
  const chatById = (id) => state.chats.find((c) => c.id === id);
  const activeChat = () => chatById(state.activeChat) || state.chats[0];
  const friendById = (id) => state.contacts.friends.find((f) => f.id === id);
  const displayName = (f) => f.remark || f.name;
  const isActiveChat = (id) => view === 'chats' && state.activeChat === id;

  function avatarHtml(ent, cls = '', online = false) {
    const color = (ent && ent.color) || GRADS[0];
    const emoji = (ent && ent.emoji) || ((ent && ent.name) ? ent.name.slice(0, 1) : '?');
    return '<div class="avatar ' + cls + '" style="background:' + color + '">' +
      esc(emoji) + (online ? '<span class="online-dot"></span>' : '') + '</div>';
  }

  function senderEntity(chat, msg) {
    if (!msg.sender) return chat;
    const member = (chat.members || []).find((m) => m.name === msg.sender);
    if (member) return member;
    return { name: msg.sender, emoji: msg.sender.slice(0, 1), color: chat.color };
  }

  function previewOf(chat) {
    const msgs = chat.messages || [];
    const m = msgs[msgs.length - 1];
    if (!m) return '还没有消息，打个招呼吧';
    if (m.type === 'system') return m.text;
    if (m.type === 'redpacket') return '[红包] ' + m.packet.blessing;
    if (m.type === 'image') return '[图片]';
    if (m.type === 'file') return '[文件] ' + m.fileName;
    const gap = m.self ? '我: ' : (chat.type === 'group' && m.sender ? m.sender + ': ' : '');
    return gap + String(m.text || '').replace(/\n/g, ' ');
  }

  /* ======================= 渲染：整体 ======================= */
  function render() {
    document.documentElement.dataset.theme = state.theme;
    $('#loginScreen').classList.toggle('hidden', state.loggedIn);
    $('#app').classList.toggle('hidden', !state.loggedIn);
    if (!state.loggedIn) return;

    let cls = 'app';
    if (view === 'moments') cls += ' mode-moments';
    if (view === 'settings') cls += ' mode-settings';
    if (detailOpen && view === 'chats') cls += ' detail-open';
    $('#app').className = cls;

    renderRail();
    renderListPanel();
    renderMain();
    renderDetail();
    if (emojiOpen) showEmojiPop(); else hideEmojiPop();
    save();
  }

  function railActiveView() {
    if (view === 'chats') {
      const c = activeChat();
      return (c && c.type === 'ai') ? 'ai' : 'chats';
    }
    return view;
  }

  function renderRail() {
    const active = railActiveView();
    $$('.rail-btn[data-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === active);
    });
    $('#railAvatar').textContent = state.me.emoji;
    const themeBtn = $('.rail-bottom [data-action="theme"]');
    if (themeBtn) {
      themeBtn.innerHTML = '<svg><use href="#' + (state.theme === 'dark' ? 'i-sun' : 'i-moon') + '"/></svg>';
    }
    updateBadges();
  }

  function updateBadges() {
    const humanUnread = state.chats
      .filter((c) => c.type !== 'ai')
      .reduce((sum, c) => sum + (c.unread || 0), 0);
    const aiChat = chatById('c_ai');
    const aiUnread = aiChat ? (aiChat.unread || 0) : 0;
    const requests = state.contacts.requests.length;

    const setDot = (id, count) => {
      const el = $('#' + id);
      if (!el) return;
      if (count > 0) {
        el.textContent = count > 99 ? '99+' : String(count);
        el.classList.remove('hidden');
      } else {
        el.classList.add('hidden');
      }
    };
    setDot('chatsDot', humanUnread);
    setDot('aiDot', aiUnread);
    setDot('contactsDot', requests);

    document.title = humanUnread
      ? '(' + humanUnread + ') HelloChat · 智能即时通讯'
      : 'HelloChat · 智能即时通讯';
  }

  /* ======================= 渲染：列表 ======================= */
  function renderListPanel() {
    if (view === 'moments' || view === 'settings') return;
    const isContacts = view === 'contacts';
    $('#listTitle').textContent = isContacts ? '通讯录' : '消息';
    $('#listSub').textContent = isContacts
      ? state.contacts.friends.length + ' 位好友 · ' + state.contacts.requests.length + ' 条新申请'
      : '保持连接，随时开聊';
    const input = $('#listSearch');
    input.placeholder = isContacts ? '搜索联系人' : '搜索会话';
    input.value = listQuery;
    $('#listAction').innerHTML = isContacts
      ? '<svg><use href="#i-user-plus"/></svg>'
      : '<svg><use href="#i-plus"/></svg>';
    $('#listAction').title = isContacts ? '添加好友' : '发起群聊';
    renderListContent();
  }

  function renderListContent() {
    const box = $('#listContent');
    if (!box) return;
    const q = listQuery.toLowerCase();

    if (view === 'chats') {
      const chats = state.chats.filter((c) => {
        if (!q) return true;
        return c.name.toLowerCase().includes(q) || previewOf(c).toLowerCase().includes(q);
      });
      if (!chats.length) {
        box.innerHTML = '<div class="empty"><div class="empty-icon">🔍</div>没有匹配的会话</div>';
        return;
      }
      box.innerHTML = chats.map((c) => {
        const unread = c.unread ? '<span class="unread">' + (c.unread > 99 ? '99+' : c.unread) + '</span>' : '';
        const online = c.type === 'friend' && c.online;
        return '<div class="chat-item ' + (c.id === state.activeChat ? 'active' : '') + '" data-action="open-chat" data-chat="' + c.id + '">' +
          avatarHtml(c, '', online) +
          '<div class="chat-main">' +
            '<div class="chat-row"><span class="chat-name">' + esc(c.name) + '</span><span class="chat-time">' + esc(c.lastTime || '') + '</span></div>' +
            '<div class="chat-row"><span class="chat-preview">' + esc(previewOf(c)) + '</span>' + unread + '</div>' +
          '</div></div>';
      }).join('');
      return;
    }

    // 通讯录
    const requests = state.contacts.requests;
    const friends = state.contacts.friends.filter((f) => {
      if (!q) return true;
      return displayName(f).toLowerCase().includes(q) || f.signature.toLowerCase().includes(q);
    });
    const groups = state.chats.filter((c) => c.type === 'group' &&
      (!q || c.name.toLowerCase().includes(q)));

    let html = '';
    html += '<div class="list-label">新的朋友</div>';
    html += '<div class="chat-item" data-action="open-requests">' +
      '<div class="avatar" style="background:linear-gradient(135deg,#5b8cff,#8b5cf6)">👋</div>' +
      '<div class="chat-main"><div class="chat-row"><span class="chat-name">新的朋友</span><span class="chat-time">' + (requests.length ? requests.length + ' 条' : '暂无') + '</span></div>' +
      '<div class="chat-row"><span class="chat-preview">好友申请与验证消息</span>' + (requests.length ? '<span class="unread">' + requests.length + '</span>' : '') + '</div></div></div>';

    html += '<div class="list-label">群聊</div>';
    if (!groups.length) {
      html += '<div class="empty" style="padding:14px 12px;text-align:left">暂无群聊</div>';
    } else {
      html += groups.map((g) => {
        const unread = g.unread ? '<span class="unread">' + g.unread + '</span>' : '';
        return '<div class="chat-item " data-action="open-chat" data-chat="' + g.id + '">' +
          avatarHtml(g) +
          '<div class="chat-main"><div class="chat-row"><span class="chat-name">' + esc(g.name) + '</span><span class="chat-time">' + esc(g.lastTime || '') + '</span></div>' +
          '<div class="chat-row"><span class="chat-preview">' + esc(previewOf(g)) + '</span>' + unread + '</div></div></div>';
      }).join('');
    }

    html += '<div class="list-label">好友</div>';
    if (!friends.length) {
      html += '<div class="empty" style="padding:14px 12px;text-align:left">暂无好友</div>';
    } else {
      html += friends.map((f) => {
        const black = state.blacklist.includes(f.id);
        return '<div class="chat-item ' + (f.id === selectedContactId ? 'active' : '') + '" data-action="open-contact" data-friend="' + f.id + '">' +
          avatarHtml(f, '', f.online) +
          '<div class="chat-main"><div class="chat-row"><span class="chat-name">' + esc(displayName(f)) + (black ? ' <span class="tag red" style="margin-left:4px">黑名单</span>' : '') + '</span></div>' +
          '<div class="chat-row"><span class="chat-preview">' + esc(f.signature) + '</span></div></div></div>';
      }).join('');
    }
    box.innerHTML = html;
  }

  /* ======================= 渲染：主区域 ======================= */
  function renderMain() {
    const main = $('#mainPanel');
    if (view === 'chats') {
      main.innerHTML = chatViewHtml();
      const box = $('#messages');
      if (box) box.scrollTop = box.scrollHeight;
    } else if (view === 'contacts') {
      main.innerHTML = contactsViewHtml();
    } else if (view === 'moments') {
      main.innerHTML = momentsViewHtml();
      const ta = $('#momentInput');
      if (ta) ta.value = momentDraft;
    } else if (view === 'settings') {
      main.innerHTML = settingsViewHtml();
    }
  }

  function subtitleOf(chat) {
    if (chat.type === 'ai') return 'AI 助手 · MCP / 知识库 / Skills 已就绪';
    if (chat.type === 'group') return (chat.members ? chat.members.length : 0) + ' 位成员';
    return chat.online ? '在线' : '离线';
  }

  function chatViewHtml() {
    const chat = activeChat();
    if (!chat) {
      return '<div class="empty"><div class="empty-icon">💬</div>暂无会话</div>';
    }
    return '<div class="chat-view">' +
      '<header class="chat-head">' +
        '<div class="who" data-action="toggle-detail">' +
          avatarHtml(chat, 'sm', chat.type === 'friend' && chat.online) +
          '<div class="who-text"><div class="who-name">' + esc(chat.name) + '</div><div class="who-sub">' + esc(subtitleOf(chat)) + '</div></div>' +
        '</div>' +
        '<div class="chat-actions">' +
          '<button class="icon-btn" data-action="call" data-mode="voice" title="语音通话"><svg><use href="#i-phone"/></svg></button>' +
          '<button class="icon-btn" data-action="call" data-mode="video" title="视频通话"><svg><use href="#i-video"/></svg></button>' +
          '<button class="icon-btn" data-action="toggle-detail" title="聊天信息"><svg><use href="#i-more"/></svg></button>' +
        '</div>' +
      '</header>' +
      '<div class="messages" id="messages">' + messagesHtml(chat) + '</div>' +
      '<div class="composer">' +
        '<div class="composer-tools">' +
          '<button class="tool-btn" data-action="tool-emoji" title="表情">🙂</button>' +
          '<button class="tool-btn" data-action="send-image" title="发送图片"><svg><use href="#i-image"/></svg></button>' +
          '<button class="tool-btn" data-action="send-file" title="发送文件"><svg><use href="#i-file"/></svg></button>' +
          '<button class="tool-btn" data-action="open-redpacket" title="发红包" style="font-size:19px">🧧</button>' +
          '<span class="composer-hint">Enter 发送 · Shift+Enter 换行</span>' +
        '</div>' +
        '<div class="composer-box">' +
          '<textarea id="msgInput" rows="1" placeholder="发消息给 ' + esc(chat.name) + '…"></textarea>' +
          '<button class="send-btn" data-action="send" title="发送"><svg><use href="#i-send"/></svg></button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function messagesHtml(chat) {
    return (chat.messages || []).map((m) => messageHtml(chat, m)).join('');
  }

  function messageHtml(chat, m) {
    if (m.type === 'system') {
      return '<div class="sys-msg">' + esc(m.text) + '</div>';
    }
    const sender = m.self ? meEntity() : senderEntity(chat, m);
    const showSender = !m.self && chat.type === 'group' && m.sender;
    return '<div class="msg-row ' + (m.self ? 'self' : '') + '">' +
      avatarHtml(sender) +
      '<div class="bubble-wrap">' +
        (showSender ? '<span class="sender">' + esc(m.sender) + '</span>' : '') +
        bubbleHtml(chat, m) +
        '<span class="meta">' + esc(m.time || '') + (m.self && m.status ? ' · ' + esc(m.status) : '') + '</span>' +
      '</div>' +
    '</div>';
  }

  function bubbleHtml(chat, m) {
    if (m.type === 'text') {
      return '<div class="bubble">' + esc(m.text).replace(/\n/g, '<br>') + '</div>';
    }
    if (m.type === 'image') {
      return '<div class="bubble bare"><div class="img-card" style="background:' + (m.grad || IMG_GRADS[0]) + '">' +
        '<span>' + esc(m.emoji || '🖼️') + '</span><span class="img-label">' + esc(m.label || '图片') + '</span></div></div>';
    }
    if (m.type === 'file') {
      return '<div class="bubble bare"><div class="file-card"><div class="file-ic"><svg><use href="#i-file"/></svg></div>' +
        '<div><div class="file-name">' + esc(m.fileName || '文件') + '</div><div class="file-size">' + esc(m.fileSize || '') + '</div></div></div></div>';
    }
    if (m.type === 'redpacket') {
      const p = m.packet || {};
      const stateText = m.self
        ? '已领取 ' + (p.claimedCount || 0) + '/' + p.count
        : (p.claimed ? '已领取' : '点击领取');
      return '<div class="bubble bare"><div class="packet-card" data-action="claim-packet" data-chat="' + chat.id + '" data-msg="' + m.id + '">' +
        '<div class="packet-icon">🧧</div>' +
        '<div><div class="packet-title">' + esc(p.blessing || '恭喜发财，大吉大利') + '</div>' +
        '<div class="packet-sub">' + (p.type === 'lucky' ? '拼手气红包' : '普通红包') + ' · ' + (p.count || 0) + ' 个</div></div>' +
        '<div class="packet-state">' + stateText + '</div>' +
      '</div></div>';
    }
    return '<div class="bubble">' + esc(m.text || '') + '</div>';
  }

  function contactsViewHtml() {
    const f = selectedContactId ? friendById(selectedContactId) : null;
    const header = '<header class="chat-head"><div class="who">' +
      '<div class="who-text"><div class="who-name">通讯录</div><div class="who-sub">' +
      state.contacts.friends.length + ' 位好友 · ' + state.contacts.requests.length + ' 条新申请</div></div></div>' +
      '<div class="chat-actions"><button class="icon-btn" data-action="add-friend" title="添加好友"><svg><use href="#i-user-plus"/></svg></button></div></header>';

    if (!f) {
      return '<div class="contact-view">' + header + '<div class="contact-scroll">' +
        '<div class="empty" style="padding-top:120px"><div class="empty-icon">👥</div>从左侧选择一位好友，查看资料</div>' +
      '</div></div>';
    }

    const black = state.blacklist.includes(f.id);
    return '<div class="contact-view">' + header + '<div class="contact-scroll">' +
      '<div class="contact-hero">' +
        avatarHtml(f, 'lg', f.online) +
        '<div class="contact-name">' + esc(displayName(f)) + '</div>' +
        '<div class="contact-id">HelloChat ID: ' + esc(f.id) + ' · ' + esc(f.region) + '</div>' +
        '<div class="contact-sig">' + esc(f.signature) + '</div>' +
        '<div style="display:flex;gap:6px;margin-top:2px">' +
          '<span class="tag ' + (f.online ? '' : 'gray') + '">' + (f.online ? '● 在线' : '○ 离线') + '</span>' +
          (black ? '<span class="tag red">已加入黑名单</span>' : '') +
        '</div>' +
        '<div class="contact-actions">' +
          '<button class="btn-primary" data-action="chat-with-contact" data-friend="' + f.id + '">发消息</button>' +
          '<button class="btn-soft" data-action="call-friend" data-friend="' + f.id + '" data-mode="voice">语音通话</button>' +
          '<button class="btn-soft" data-action="call-friend" data-friend="' + f.id + '" data-mode="video">视频通话</button>' +
        '</div>' +
      '</div>' +
      '<div class="setting-card">' +
        '<h4>好友资料</h4>' +
        '<div class="setting-row"><div><div class="setting-label">昵称</div><div class="setting-sub">' + esc(f.name) + '</div></div>' +
          '<button class="btn-soft" data-action="set-remark" data-friend="' + f.id + '">设置备注</button></div>' +
        '<div class="setting-row"><div><div class="setting-label">个性签名</div><div class="setting-sub">' + esc(f.signature) + '</div></div></div>' +
        '<div class="setting-row"><div><div class="setting-label">拉黑与删除</div><div class="setting-sub">拉黑后对方消息将被拦截；删除后聊天记录保留在本机</div></div>' +
          '<div style="display:flex;gap:8px">' +
            '<button class="btn-soft danger" data-action="blacklist-contact" data-friend="' + f.id + '">' + (black ? '移出黑名单' : '加入黑名单') + '</button>' +
            '<button class="btn-soft danger" data-action="delete-friend" data-friend="' + f.id + '">删除好友</button>' +
          '</div></div>' +
      '</div>' +
    '</div></div>';
  }

  function momentCardHtml(m) {
    const images = (m.images && m.images.length)
      ? '<div class="moment-images cols-' + Math.min(m.images.length, 3) + '">' +
          m.images.map((img) => '<div class="moment-img" style="background:' + img.grad + '">' + (img.emoji || '🖼️') + '</div>').join('') +
        '</div>'
      : '';
    const likes = m.likes.length
      ? '<div class="moment-likes">❤️ ' + m.likes.map((n) => esc(n)).join('、') + '</div>'
      : '';
    const comments = m.comments.length
      ? '<div class="moment-comments">' + m.comments.map((c) =>
          '<div class="moment-comment"><span class="cname">' + esc(c.name) + '</span>：' + esc(c.text) + '</div>').join('') + '</div>'
      : '';
    return '<article class="moment-card">' +
      '<div class="moment-head">' + avatarHtml(m.author, 'sm') +
        '<div><div class="moment-name">' + esc(m.author.name) + '</div><div class="moment-time">' + esc(m.time) + '</div></div></div>' +
      '<div class="moment-text">' + esc(m.text).replace(/\n/g, '<br>') + '</div>' +
      images +
      '<div class="moment-bar">' +
        '<button class="moment-btn ' + (m.liked ? 'active' : '') + '" data-action="like-moment" data-moment="' + m.id + '">❤️ ' + (m.likes.length || '') + '</button>' +
        '<button class="moment-btn" data-action="comment-moment" data-moment="' + m.id + '">💬 评论</button>' +
      '</div>' + likes + comments +
    '</article>';
  }

  function momentsViewHtml() {
    return '<div class="moments-view">' +
      '<header class="chat-head"><div class="who"><div class="who-text"><div class="who-name">朋友圈</div><div class="who-sub">分享生活，记录此刻</div></div></div>' +
        '<div class="chat-actions"><button class="icon-btn" data-action="scroll-publish" title="发布"><svg><use href="#i-edit"/></svg></button></div></header>' +
      '<div class="moments-scroll"><div class="moments-inner">' +
        '<div class="moments-cover">' + avatarHtml(meEntity(), 'lg') +
          '<div><div class="cover-title">' + esc(state.me.name) + '</div><div class="cover-sub">' + esc(state.me.signature) + '</div></div></div>' +
        '<form class="publish-card" id="momentForm">' + avatarHtml(meEntity(), 'sm') +
          '<div class="publish-body"><textarea id="momentInput" placeholder="这一刻的想法…"></textarea>' +
            '<div class="publish-actions"><span class="publish-hint">朋友圈 · 原型演示</span>' +
            '<button class="btn-primary sm" type="submit">发布</button></div></div>' +
        '</form>' +
        state.moments.map(momentCardHtml).join('') +
      '</div></div></div>';
  }

  function settingsViewHtml() {
    const blackRows = state.blacklist.map((id) => {
      const f = friendById(id);
      if (!f) return '';
      return '<div class="blacklist-row"><div class="blacklist-left">' + avatarHtml(f, 'sm') +
        '<span>' + esc(displayName(f)) + '</span></div>' +
        '<button class="btn-soft" data-action="unblock-friend" data-friend="' + f.id + '">解除</button></div>';
    }).join('');

    return '<div class="settings-view">' +
      '<header class="chat-head"><div class="who"><div class="who-text"><div class="who-name">设置</div><div class="who-sub">账号、外观与演示数据</div></div></div></header>' +
      '<div class="settings-scroll"><div class="settings-inner">' +
        '<div class="profile-card">' + avatarHtml(meEntity(), 'lg') +
          '<div class="profile-info"><div class="profile-name">' + esc(state.me.name) + '</div>' +
            '<div class="profile-id">HelloChat ID: ' + esc(state.me.id) + '</div>' +
            '<div class="profile-sig">' + esc(state.me.signature) + '</div></div>' +
          '<div class="profile-actions">' +
            '<button class="btn-soft" data-action="edit-profile">编辑昵称</button>' +
            '<button class="btn-soft" data-action="edit-avatar">更换头像</button>' +
          '</div></div>' +

        '<div class="setting-card"><h4>外观</h4>' +
          '<div class="setting-row"><div><div class="setting-label">深色模式</div><div class="setting-sub">跟随你的喜好切换界面主题</div></div>' +
            '<button class="btn-soft" data-action="theme">' + (state.theme === 'dark' ? '切换为浅色' : '切换为深色') + '</button></div>' +
          '<div class="setting-row"><div><div class="setting-label">消息通知</div><div class="setting-sub">新消息提醒（演示开关）</div></div>' +
            '<div class="switch ' + (state.settings.notifications ? 'on' : '') + '" data-action="toggle-notify"></div></div>' +
        '</div>' +

        '<div class="setting-card"><h4>隐私</h4>' +
          (blackRows
            ? blackRows
            : '<div class="setting-row"><div><div class="setting-label">黑名单</div><div class="setting-sub">暂无被拉黑的联系人</div></div></div>') +
        '</div>' +

        '<div class="setting-card"><h4>数据</h4>' +
          '<div class="setting-row"><div><div class="setting-label">重置演示数据</div><div class="setting-sub">恢复默认的会话、好友和朋友圈内容</div></div>' +
            '<button class="btn-soft danger" data-action="reset-demo">重置</button></div>' +
        '</div>' +

        '<div class="setting-card"><h4>关于</h4>' +
          '<div class="setting-row"><div class="about-line">HelloChat 原型 v0.1<br>' +
            '技术规划：Spring Boot 3 · Netty / WebSocket · MySQL · Redis · Kafka · Elasticsearch · MinIO · Nacos · AgentScope Java<br>' +
            '当前为纯前端演示，数据保存在浏览器 localStorage。</div></div>' +
        '</div>' +

        '<button class="btn-danger-ghost" data-action="logout">退出登录</button>' +
        '<p style="text-align:center;font-size:10.5px;color:var(--muted);margin-top:14px">HelloChat · A learning-first IM project</p>' +
      '</div></div></div>';
  }

  /* ======================= 渲染：右侧详情 ======================= */
  function renderDetail() {
    const panel = $('#detailPanel');
    if (!detailOpen || view !== 'chats') {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');
    const chat = activeChat();
    if (!chat) { panel.innerHTML = ''; return; }

    const closeBtn = '<button class="icon-btn" data-action="close-detail"><svg><use href="#i-close"/></svg></button>';

    if (chat.type === 'group') {
      const members = chat.members || [];
      panel.innerHTML =
        '<div class="detail-head"><span>聊天信息</span>' + closeBtn + '</div>' +
        '<div class="detail-profile">' + avatarHtml(chat, 'lg') +
          '<div class="detail-name">' + esc(chat.name) + '</div>' +
          '<div class="detail-id">' + members.length + ' 位成员</div></div>' +
        '<div class="detail-card"><h4>群公告</h4><p>' + esc(chat.notice || '暂无群公告') + '</p></div>' +
        '<button class="btn-soft" data-action="group-announcement" data-chat="' + chat.id + '">编辑群公告</button>' +
        '<div class="detail-card"><h4>群成员</h4><div class="member-grid">' +
          members.map((m) => '<div class="member">' + avatarHtml(m, 'sm') + '<span>' + esc(m.name) + '</span></div>').join('') +
        '</div></div>' +
        '<button class="btn-soft danger" data-action="exit-group" data-chat="' + chat.id + '">退出群聊</button>';
      return;
    }

    if (chat.type === 'ai') {
      panel.innerHTML =
        '<div class="detail-head"><span>AI 助手</span>' + closeBtn + '</div>' +
        '<div class="detail-profile">' + avatarHtml(chat, 'lg') +
          '<div class="detail-name">HelloChat AI</div><div class="detail-id">AgentScope Java · 演示模式</div>' +
          '<span class="tag">● 在线</span></div>' +
        '<div class="detail-card"><h4>能力矩阵</h4><div class="cap-list">' +
          '<div class="cap-item"><span class="cap-dot"></span>MCP 工具调用（web-search / knowledge-base / calendar）</div>' +
          '<div class="cap-item"><span class="cap-dot"></span>知识库 RAG（混合检索 + Rerank）</div>' +
          '<div class="cap-item"><span class="cap-dot"></span>Skills（消息总结 / 代码评审 / 会议纪要）</div>' +
          '<div class="cap-item"><span class="cap-dot"></span>会话记忆与多轮上下文</div>' +
        '</div></div>' +
        '<div class="detail-card"><h4>规划</h4><p>当前原型使用内置回复模拟；后续接入 AgentScope Java 2.x + 通义千问，提供流式输出与工具调用可视化。</p></div>';
      return;
    }

    const friend = state.contacts.friends.find((f) => f.chatId === chat.id) ||
      state.contacts.friends.find((f) => f.name === chat.name);
    if (!friend) {
      panel.innerHTML = '<div class="detail-head"><span>聊天信息</span>' + closeBtn + '</div>' +
        '<div class="detail-profile">' + avatarHtml(chat, 'lg') + '<div class="detail-name">' + esc(chat.name) + '</div></div>';
      return;
    }
    const black = state.blacklist.includes(friend.id);
    panel.innerHTML =
      '<div class="detail-head"><span>聊天信息</span>' + closeBtn + '</div>' +
      '<div class="detail-profile">' + avatarHtml(friend, 'lg', friend.online) +
        '<div class="detail-name">' + esc(displayName(friend)) + '</div>' +
        '<div class="detail-id">HelloChat ID: ' + esc(friend.id) + '</div>' +
        '<div class="detail-sig">' + esc(friend.signature) + '</div>' +
        (black ? '<span class="tag red">已加入黑名单</span>' : '') + '</div>' +
      '<div class="detail-card"><h4>资料</h4><p>地区：' + esc(friend.region) + '<br>昵称：' + esc(friend.name) +
        (friend.remark ? '<br>备注：' + esc(friend.remark) : '') + '</p></div>' +
      '<div class="detail-actions">' +
        '<div class="row"><button class="btn-soft" data-action="set-remark" data-friend="' + friend.id + '">设置备注</button>' +
        '<button class="btn-soft danger" data-action="blacklist-contact" data-friend="' + friend.id + '">' + (black ? '移出黑名单' : '加入黑名单') + '</button></div>' +
        '<button class="btn-soft danger" data-action="delete-friend" data-friend="' + friend.id + '">删除好友</button>' +
      '</div>';
  }

  /* ======================= 交互：导航 / 会话 ======================= */
  function go(nextView) {
    if (nextView === 'ai') {
      view = 'chats';
      state.activeChat = 'c_ai';
    } else {
      view = nextView;
      if (nextView === 'chats') {
        const cur = activeChat();
        if (cur && cur.type === 'ai') {
          const firstHuman = state.chats.find((c) => c.type !== 'ai');
          if (firstHuman) state.activeChat = firstHuman.id;
        }
      }
      if (nextView === 'contacts' && !selectedContactId && state.contacts.friends.length) {
        selectedContactId = state.contacts.friends[0].id;
      }
    }
    detailOpen = false;
    listQuery = '';
    render();
    if (nextView === 'ai') {
      const ta = $('#msgInput');
      if (ta) ta.focus();
    }
  }

  function openChat(id) {
    const chat = chatById(id);
    if (!chat) return;
    state.activeChat = id;
    chat.unread = 0;
    view = 'chats';
    detailOpen = false;
    save();
    render();
    const ta = $('#msgInput');
    if (ta) ta.focus();
  }

  function selectContact(id) {
    selectedContactId = id;
    view = 'contacts';
    render();
  }

  function refreshMessages() {
    const chat = activeChat();
    const box = $('#messages');
    if (!chat || !box) return;
    box.innerHTML = messagesHtml(chat);
    box.scrollTop = box.scrollHeight;
  }

  function sendCurrentMessage() {
    const chat = activeChat();
    const ta = $('#msgInput');
    if (!chat || !ta) return;
    const text = ta.value.trim();
    if (!text) return;
    const msg = { id: uid('m'), self: true, type: 'text', text, time: timeNow(), status: '已送达' };
    chat.messages.push(msg);
    chat.lastTime = msg.time;
    chat.unread = 0;
    ta.value = '';
    ta.style.height = '26px';
    save();
    refreshMessages();
    renderListContent();
    setTimeout(() => {
      msg.status = '已读';
      if (isActiveChat(chat.id)) refreshMessages();
      save();
    }, 900);
    simulateReply(chat);
  }

  /* ======================= 模拟回复 ======================= */
  const FRIEND_REPLIES = {
    '林小雨': [
      '哈哈好呀，原型看起来不错！',
      '你这个界面比微信还好看 😂',
      '语音通话什么时候能做？我想试试',
      '红包功能做出来记得叫我抢 🧧'
    ],
    '陈子昂': [
      '消息 ACK 那块建议先做本地序号，再接服务端确认。',
      'Kafka 在红包落库场景要保证幂等，记得加去重表。',
      '这个点我觉得可以放到 M2 再做。',
      '可以，先按模块化单体把链路跑通。'
    ],
    '王教授': [
      '注意把分布式事务的边界想清楚。',
      '设计文档写好后发我看看。',
      '第三章的论证还需要补充实验数据。',
      '不错，继续保持。'
    ]
  };
  const GROUP_REPLIES = [
    '这个方案我同意，先把链路跑通再优化。',
    '周五评审我可以负责讲消息模块。',
    'Kafka 那边的消费者组配置我整理一份。',
    '记得把接口文档同步到仓库里。',
    '红包模块的压测数据出来了，QPS 比预期好。',
    '我今晚把时序图补上。'
  ];
  const GENERIC_REPLIES = ['收到~', '好呀，回头细聊', '这个想法不错 👍', '我看看，晚点回复你'];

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
    return '我理解你的问题了。作为演示版，我可以围绕 IM 架构、消息可靠性、红包并发、Agent（MCP / 知识库 / skills）展开回答。\n你也可以试试：「消息的冷热数据怎么分离？」\n\n（正式版将接入 AgentScope Java + 大模型流式输出）';
  }

  function simulateReply(chat) {
    if (!chat || !chat.messages) return;
    let responder;
    if (chat.type === 'ai') {
      responder = chat;
    } else if (chat.type === 'group') {
      const pool = (chat.members || []).filter((m) => m.name !== state.me.name);
      responder = pool.length ? pick(pool) : chat;
    } else {
      responder = chat;
    }
    const responderName = responder.name;

    const typingDelay = chat.type === 'ai' ? 500 : 600;
    const replyDelay = chat.type === 'ai' ? 1700 : 1900;

    setTimeout(() => {
      if (!isActiveChat(chat.id)) return;
      const box = $('#messages');
      if (!box || $('#typingRow')) return;
      const row = document.createElement('div');
      row.className = 'msg-row';
      row.id = 'typingRow';
      row.innerHTML = avatarHtml(responder) + '<div class="typing"><span></span><span></span><span></span></div>';
      box.appendChild(row);
      box.scrollTop = box.scrollHeight;
    }, typingDelay);

    setTimeout(() => {
      const typingRow = $('#typingRow');
      if (typingRow) typingRow.remove();

      let text;
      if (chat.type === 'ai') {
        text = aiAnswer(lastSelfText(chat));
      } else if (chat.type === 'group') {
        text = pick(GROUP_REPLIES);
      } else {
        text = pick(FRIEND_REPLIES[chat.name] || GENERIC_REPLIES);
      }

      const msg = {
        id: uid('m'), self: false, type: 'text', time: timeNow(), text
      };
      if (chat.type === 'ai') {
        msg.sender = 'HelloChat AI';
      } else if (chat.type === 'group') {
        msg.sender = responderName;
      }
      chat.messages.push(msg);
      chat.lastTime = msg.time;

      if (isActiveChat(chat.id)) {
        chat.unread = 0;
        refreshMessages();
      } else {
        chat.unread = (chat.unread || 0) + 1;
        renderListContent();
      }
      save();
      updateBadges();
    }, replyDelay);
  }

  function lastSelfText(chat) {
    for (let i = chat.messages.length - 1; i >= 0; i -= 1) {
      const m = chat.messages[i];
      if (m.self && m.type === 'text') return m.text;
    }
    return '';
  }

  /* ======================= 红包 ======================= */
  function claimPacket(chatId, msgId) {
    const chat = chatById(chatId);
    if (!chat) return;
    const msg = chat.messages.find((m) => m.id === msgId);
    if (!msg || msg.type !== 'redpacket') return;
    const p = msg.packet;

    if (msg.self) {
      toast('红包已被领取 ' + (p.claimedCount || 0) + '/' + p.count);
      return;
    }
    if (p.claimed) {
      toast('这个红包你已经领过啦');
      return;
    }
    const share = Math.max(0.01, (p.amount / p.count) * (0.6 + Math.random() * 1.1));
    const amount = Math.min(share, p.amount).toFixed(2);
    p.claimed = true;
    p.claimedCount = Math.min(p.count, (p.claimedCount || 0) + 1);
    p.claimedAmount = amount;
    chat.messages.push({
      id: uid('m'), type: 'system', time: timeNow(),
      text: '你领取了 ' + (msg.sender || chat.name) + ' 的红包'
    });
    chat.lastTime = timeNow();
    save();
    refreshMessages();
    renderListContent();
    toast('🧧 抢到 ¥' + amount + '，已存入零钱');
  }

  function openRedPacketModal() {
    const chat = activeChat();
    if (!chat) return;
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

  function submitRedPacket(form) {
    const chat = activeChat();
    if (!chat) return;
    const data = new FormData(form);
    const amount = Number(data.get('amount'));
    const count = Math.floor(Number(data.get('count')));
    const type = String(data.get('type') || 'lucky');
    const blessing = String(data.get('blessing') || '').trim() || '恭喜发财，大吉大利';
    if (!(amount > 0) || !(count >= 1) || amount < count * 0.01) {
      toast('金额或个数不合法');
      return;
    }
    const msg = {
      id: uid('m'), self: true, type: 'redpacket', time: timeNow(),
      packet: { blessing, amount, count, type, claimed: false, claimedCount: 0 }
    };
    chat.messages.push(msg);
    chat.lastTime = msg.time;
    save();
    closeModal();
    refreshMessages();
    renderListContent();
    toast('红包已发出 🧧');

    setTimeout(() => {
      if (!chat.messages.find((m) => m.id === msg.id)) return;
      let claimer;
      if (chat.type === 'group') {
        const pool = (chat.members || []).filter((m) => m.name !== state.me.name);
        claimer = pool.length ? pick(pool).name : '群成员';
      } else if (chat.type === 'ai') {
        claimer = 'HelloChat AI';
      } else {
        claimer = chat.name;
      }
      const p = msg.packet;
      p.claimedCount = Math.min(p.count, (p.claimedCount || 0) + 1 + Math.floor(Math.random() * 2));
      chat.messages.push({ id: uid('m'), type: 'system', time: timeNow(), text: claimer + ' 领取了你的红包' });
      chat.lastTime = timeNow();
      save();
      if (isActiveChat(chat.id)) refreshMessages();
      renderListContent();
    }, 2600);
  }

  /* ======================= 消息类型 ======================= */
  function sendImage() {
    const chat = activeChat();
    if (!chat) return;
    chat.messages.push({
      id: uid('m'), self: true, type: 'image', time: timeNow(),
      grad: pick(IMG_GRADS), emoji: pick(['🌄', '🍜', '📸', '🎨', '🐳']), label: '图片'
    });
    chat.lastTime = timeNow();
    save();
    refreshMessages();
    renderListContent();
    simulateReply(chat);
  }

  function sendFile() {
    const chat = activeChat();
    if (!chat) return;
    const files = [
      { fileName: '产品原型说明_v2.pdf', fileSize: '2.4 MB' },
      { fileName: '接口设计草案.md', fileSize: '18 KB' },
      { fileName: '压测报告_2026-11.xlsx', fileSize: '860 KB' }
    ];
    const f = pick(files);
    chat.messages.push({ id: uid('m'), self: true, type: 'file', time: timeNow(), fileName: f.fileName, fileSize: f.fileSize });
    chat.lastTime = timeNow();
    save();
    refreshMessages();
    renderListContent();
    simulateReply(chat);
  }

  /* ======================= 弹窗 ======================= */
  function openModal(html) {
    const root = $('#modalRoot');
    root.classList.remove('hidden');
    root.innerHTML = '<div class="modal">' + html + '</div>';
  }
  function closeModal() {
    const root = $('#modalRoot');
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  function openAddFriendModal() {
    openModal(
      '<h3>添加好友</h3>' +
      '<form id="addFriendForm">' +
        '<div class="field"><label>账号 / 昵称</label><input name="query" placeholder="输入对方的 HelloChat 号或昵称" required></div>' +
        '<div class="field"><label>验证消息</label><input name="msg" placeholder="我是…"></div>' +
        '<div class="modal-actions"><button type="button" class="btn-soft" data-action="modal-close">取消</button>' +
          '<button type="submit" class="btn-primary">发送申请</button></div>' +
      '</form>'
    );
  }

  function submitAddFriend(form) {
    const data = new FormData(form);
    const name = String(data.get('query') || '').trim();
    const msg = String(data.get('msg') || '').trim();
    if (!name) return;
    state.contacts.friends.unshift({
      id: uid('f'), name, emoji: name.slice(0, 1), color: pick(GRADS),
      region: '未知', signature: msg || '通过搜索添加', online: true
    });
    save();
    closeModal();
    render();
    toast('已添加好友「' + name + '」（演示模式）');
  }

  function openCreateGroupModal() {
    const friends = state.contacts.friends;
    openModal(
      '<h3>发起群聊</h3>' +
      '<form id="createGroupForm">' +
        '<div class="field"><label>群名称</label><input name="name" placeholder="给群聊起个名字" required></div>' +
        '<div class="field"><label>选择成员（' + friends.length + ' 位好友）</label><div class="check-list">' +
          friends.map((f) => '<label class="check-row"><input type="checkbox" name="member" value="' + f.id + '">' +
            avatarHtml(f, 'sm') + '<span class="name">' + esc(displayName(f)) + '</span></label>').join('') +
        '</div></div>' +
        '<div class="modal-actions"><button type="button" class="btn-soft" data-action="modal-close">取消</button>' +
          '<button type="submit" class="btn-primary">创建群聊</button></div>' +
      '</form>'
    );
  }

  function submitCreateGroup(form) {
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    const memberIds = data.getAll('member');
    if (!name) { toast('请填写群名称'); return; }
    if (!memberIds.length) { toast('请至少选择一位成员'); return; }
    const members = [{
      name: state.me.name, emoji: state.me.emoji, color: state.me.color, role: '我'
    }].concat(memberIds.map((id) => {
      const f = friendById(id);
      return f ? { name: displayName(f), emoji: f.emoji, color: f.color } : null;
    }).filter(Boolean));
    const chat = {
      id: uid('c'), type: 'group', name, emoji: '👥', color: pick(GRADS),
      unread: 0, lastTime: timeNow(), notice: '暂无群公告', members,
      messages: [{ id: uid('m'), type: 'system', time: timeNow(), text: '你创建了群聊，快和大家打个招呼吧' }]
    };
    state.chats.unshift(chat);
    state.activeChat = chat.id;
    view = 'chats';
    detailOpen = false;
    save();
    closeModal();
    render();
    toast('群聊「' + name + '」创建成功');
  }

  function openRequestsModal() {
    const requests = state.contacts.requests;
    openModal(
      '<h3>新的朋友</h3>' +
      (requests.length
        ? requests.map((r) =>
            '<div class="request-row">' + avatarHtml(r, 'sm') +
              '<div class="request-info"><div class="request-name">' + esc(r.name) + '</div>' +
              '<div class="request-msg">' + esc(r.message) + ' · ' + esc(r.time) + '</div></div>' +
              '<div class="request-actions">' +
                '<button class="btn-soft" data-action="reject-request" data-request="' + r.id + '">拒绝</button>' +
                '<button class="btn-primary" data-action="accept-request" data-request="' + r.id + '">接受</button>' +
              '</div></div>').join('')
        : '<div class="empty"><div class="empty-icon">📭</div>暂无新的好友申请</div>') +
      '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">关闭</button></div>'
    );
  }

  function openNoticeModal(chatId) {
    const chat = chatById(chatId);
    if (!chat) return;
    openModal(
      '<h3>编辑群公告</h3>' +
      '<form id="noticeForm" data-chat="' + chat.id + '">' +
        '<div class="field"><label>群公告</label><textarea name="notice">' + esc(chat.notice || '') + '</textarea></div>' +
        '<div class="modal-actions"><button type="button" class="btn-soft" data-action="modal-close">取消</button>' +
          '<button type="submit" class="btn-primary">保存</button></div>' +
      '</form>'
    );
  }

  /* ======================= 联系人操作 ======================= */
  function acceptRequest(id) {
    const idx = state.contacts.requests.findIndex((r) => r.id === id);
    if (idx < 0) return;
    const r = state.contacts.requests[idx];
    state.contacts.requests.splice(idx, 1);
    state.contacts.friends.unshift({
      id: uid('f'), name: r.name, emoji: r.emoji, color: r.color,
      region: '未知', signature: '来自好友申请', online: true
    });
    save();
    closeModal();
    render();
    toast('已添加好友「' + r.name + '」');
  }

  function rejectRequest(id) {
    state.contacts.requests = state.contacts.requests.filter((r) => r.id !== id);
    save();
    closeModal();
    render();
    toast('已拒绝好友申请');
  }

  function ensureFriendChat(friend) {
    if (friend.chatId) {
      const existing = chatById(friend.chatId);
      if (existing) return existing;
    }
    const chat = {
      id: uid('c'), type: 'friend', name: displayName(friend), emoji: friend.emoji, color: friend.color,
      online: friend.online, unread: 0, lastTime: '', messages: []
    };
    state.chats.push(chat);
    friend.chatId = chat.id;
    save();
    return chat;
  }

  function chatWithContact(friendId) {
    const friend = friendById(friendId);
    if (!friend) return;
    const chat = ensureFriendChat(friend);
    openChat(chat.id);
  }

  function toggleBlacklist(friendId) {
    const friend = friendById(friendId);
    if (!friend) return;
    const idx = state.blacklist.indexOf(friendId);
    if (idx >= 0) {
      state.blacklist.splice(idx, 1);
      toast('已将「' + displayName(friend) + '」移出黑名单');
    } else {
      state.blacklist.push(friendId);
      toast('已将「' + displayName(friend) + '」加入黑名单（演示）');
    }
    save();
    render();
  }

  function deleteFriend(friendId) {
    const friend = friendById(friendId);
    if (!friend) return;
    if (!confirm('确定删除好友「' + displayName(friend) + '」吗？')) return;
    state.contacts.friends = state.contacts.friends.filter((f) => f.id !== friendId);
    state.blacklist = state.blacklist.filter((id) => id !== friendId);
    if (friend.chatId) {
      state.chats = state.chats.filter((c) => c.id !== friend.chatId);
      if (state.activeChat === friend.chatId) {
        const next = state.chats[0];
        if (next) state.activeChat = next.id;
      }
    }
    if (selectedContactId === friendId) selectedContactId = null;
    save();
    render();
    toast('已删除好友');
  }

  function setRemark(friendId) {
    const friend = friendById(friendId);
    if (!friend) return;
    const value = prompt('设置备注（留空则清除）', friend.remark || '');
    if (value === null) return;
    friend.remark = value.trim() || '';
    if (friend.chatId) {
      const chat = chatById(friend.chatId);
      if (chat) chat.name = displayName(friend);
    }
    save();
    render();
    toast('备注已更新');
  }

  function exitGroup(chatId) {
    const chat = chatById(chatId);
    if (!chat) return;
    if (!confirm('确定退出群聊「' + chat.name + '」吗？')) return;
    state.chats = state.chats.filter((c) => c.id !== chatId);
    if (state.activeChat === chatId) {
      const next = state.chats[0];
      if (next) state.activeChat = next.id;
    }
    detailOpen = false;
    save();
    render();
    toast('已退出群聊');
  }

  /* ======================= 朋友圈 ======================= */
  function publishMoment() {
    const text = momentDraft.trim();
    if (!text) { toast('写点什么再发布吧'); return; }
    state.moments.unshift({
      id: uid('mo'), author: meEntity(), time: '刚刚', text,
      images: [], likes: [], liked: false, comments: []
    });
    momentDraft = '';
    save();
    render();
    toast('已发布到朋友圈 🎉');
  }

  function toggleMomentLike(id) {
    const m = state.moments.find((x) => x.id === id);
    if (!m) return;
    const me = state.me.name;
    if (m.liked) {
      m.liked = false;
      m.likes = m.likes.filter((n) => n !== me);
    } else {
      m.liked = true;
      if (!m.likes.includes(me)) m.likes.push(me);
    }
    save();
    render();
  }

  function commentMoment(id) {
    const m = state.moments.find((x) => x.id === id);
    if (!m) return;
    const text = prompt('评论 ' + m.author.name + ' 的动态：');
    if (!text || !text.trim()) return;
    m.comments.push({ name: state.me.name, text: text.trim() });
    save();
    render();
    toast('评论已发布');
  }

  /* ======================= 通话 ======================= */
  function clearCallTimers() {
    if (callTimer) { clearInterval(callTimer); callTimer = null; }
    if (callTimeout) { clearTimeout(callTimeout); callTimeout = null; }
  }

  function openCall(mode, target) {
    const root = $('#callRoot');
    if (!root || !target) return;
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
      const status = $('#callStatus');
      if (!status) return;
      let seconds = 0;
      status.textContent = '通话中 00:00';
      callTimer = setInterval(() => {
        seconds += 1;
        const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
        const ss = String(seconds % 60).padStart(2, '0');
        const el = $('#callStatus');
        if (el) el.textContent = '通话中 ' + mm + ':' + ss;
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

  /* ======================= 表情 ======================= */
  function showEmojiPop() {
    const pop = $('#emojiPop');
    if (!pop) return;
    pop.classList.remove('hidden');
    pop.innerHTML = '<div class="emoji-grid">' + EMOJIS.map((e) =>
      '<button class="emoji-cell" data-action="insert-emoji" data-emoji="' + e + '">' + e + '</button>').join('') + '</div>';
  }
  function hideEmojiPop() {
    const pop = $('#emojiPop');
    if (!pop) return;
    pop.classList.add('hidden');
  }
  function insertEmoji(emoji) {
    const ta = $('#msgInput');
    if (!ta) return;
    const start = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
    const end = ta.selectionEnd == null ? ta.value.length : ta.selectionEnd;
    ta.value = ta.value.slice(0, start) + emoji + ta.value.slice(end);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = start + emoji.length;
    emojiOpen = false;
    hideEmojiPop();
  }

  /* ======================= Toast ======================= */
  function toast(message) {
    const root = $('#toastRoot');
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 280);
    }, 2200);
  }

  /* ======================= 事件处理 ======================= */
  function handleClick(event) {
    const target = event.target;

    if (target.id === 'modalRoot') {
      closeModal();
      return;
    }
    if (emojiOpen && !target.closest('#emojiPop') && !target.closest('[data-action="tool-emoji"]')) {
      emojiOpen = false;
      hideEmojiPop();
    }

    const el = target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;

    switch (action) {
      case 'nav':
        go(el.dataset.view);
        break;
      case 'open-chat':
        openChat(el.dataset.chat);
        break;
      case 'open-contact':
        selectContact(el.dataset.friend);
        break;
      case 'send':
        sendCurrentMessage();
        break;
      case 'tool-emoji':
        emojiOpen = !emojiOpen;
        if (emojiOpen) showEmojiPop(); else hideEmojiPop();
        break;
      case 'insert-emoji':
        insertEmoji(el.dataset.emoji);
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
      case 'claim-packet':
        claimPacket(el.dataset.chat, el.dataset.msg);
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
        if (chat) openCall(el.dataset.mode, chat);
        break;
      }
      case 'call-friend': {
        const f = friendById(el.dataset.friend);
        if (f) openCall(el.dataset.mode, { name: displayName(f), emoji: f.emoji, color: f.color });
        break;
      }
      case 'hangup':
        closeCall();
        break;
      case 'list-action':
        if (view === 'contacts') openAddFriendModal(); else openCreateGroupModal();
        break;
      case 'add-friend':
        openAddFriendModal();
        break;
      case 'create-group':
        openCreateGroupModal();
        break;
      case 'open-requests':
        openRequestsModal();
        break;
      case 'accept-request':
        acceptRequest(el.dataset.request);
        break;
      case 'reject-request':
        rejectRequest(el.dataset.request);
        break;
      case 'chat-with-contact':
        chatWithContact(el.dataset.friend);
        break;
      case 'blacklist-contact':
        toggleBlacklist(el.dataset.friend);
        break;
      case 'unblock-friend':
        toggleBlacklist(el.dataset.friend);
        break;
      case 'delete-friend':
        deleteFriend(el.dataset.friend);
        break;
      case 'set-remark':
        setRemark(el.dataset.friend);
        break;
      case 'group-announcement':
        openNoticeModal(el.dataset.chat);
        break;
      case 'exit-group':
        exitGroup(el.dataset.chat);
        break;
      case 'like-moment':
        toggleMomentLike(el.dataset.moment);
        break;
      case 'comment-moment':
        commentMoment(el.dataset.moment);
        break;
      case 'scroll-publish': {
        const ta = $('#momentInput');
        if (ta) { ta.focus(); ta.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        break;
      }
      case 'theme':
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        save();
        render();
        break;
      case 'toggle-notify':
        state.settings.notifications = !state.settings.notifications;
        save();
        render();
        break;
      case 'edit-profile': {
        const name = prompt('输入新的昵称', state.me.name);
        if (name && name.trim()) {
          state.me.name = name.trim();
          save();
          render();
          toast('昵称已更新');
        }
        break;
      }
      case 'edit-avatar': {
        const emoji = prompt('输入一个 emoji 作为头像', state.me.emoji);
        if (emoji && emoji.trim()) {
          state.me.emoji = emoji.trim().slice(0, 4);
          save();
          render();
          toast('头像已更新');
        }
        break;
      }
      case 'reset-demo':
        if (!confirm('确定重置所有演示数据吗？')) break;
        state = defaultState();
        state.loggedIn = true;
        view = 'chats';
        selectedContactId = null;
        detailOpen = false;
        momentDraft = '';
        save();
        render();
        toast('演示数据已重置');
        break;
      case 'logout':
        state.loggedIn = false;
        save();
        render();
        toast('已退出登录');
        break;
      case 'modal-close':
        closeModal();
        break;
      case 'login-tab': {
        loginMode = el.dataset.tab;
        $$('.login-tabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === loginMode));
        const nickLabel = $('#nickLabel');
        const nickInput = $('#loginNick');
        const isRegister = loginMode === 'register';
        nickLabel.classList.toggle('hidden', !isRegister);
        nickInput.classList.toggle('hidden', !isRegister);
        $('#loginBtn').textContent = isRegister ? '注册并进入' : '进入 HelloChat';
        break;
      }
      default:
        break;
    }
  }

  function handleSubmit(event) {
    const form = event.target;
    if (!form || !form.id) return;
    event.preventDefault();

    if (form.id === 'loginForm') {
      const account = $('#loginAccount').value.trim();
      const password = $('#loginPassword').value.trim();
      const nick = $('#loginNick').value.trim();
      if (!account || !password) { toast('请输入账号和密码'); return; }
      state.loggedIn = true;
      if (nick) state.me.name = nick;
      save();
      render();
      toast('欢迎回来，' + state.me.name + '！');
      return;
    }
    if (form.id === 'addFriendForm') {
      submitAddFriend(form);
      return;
    }
    if (form.id === 'createGroupForm') {
      submitCreateGroup(form);
      return;
    }
    if (form.id === 'redPacketForm') {
      submitRedPacket(form);
      return;
    }
    if (form.id === 'noticeForm') {
      const chat = chatById(form.dataset.chat);
      if (chat) {
        chat.notice = new FormData(form).get('notice').toString().trim() || '暂无群公告';
        save();
        closeModal();
        render();
        toast('群公告已更新');
      }
      return;
    }
    if (form.id === 'momentForm') {
      publishMoment();
      return;
    }
  }

  function handleInput(event) {
    const el = event.target;
    if (!el || !el.id) return;
    if (el.id === 'listSearch') {
      listQuery = el.value.trim().toLowerCase();
      renderListContent();
      return;
    }
    if (el.id === 'momentInput') {
      momentDraft = el.value;
      return;
    }
    if (el.id === 'msgInput') {
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 120) + 'px';
    }
  }

  function handleKeydown(event) {
    if (event.target && event.target.id === 'msgInput') {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendCurrentMessage();
      }
    }
    if (event.key === 'Escape') {
      if (!$('#modalRoot').classList.contains('hidden')) closeModal();
      if (!$('#callRoot').classList.contains('hidden')) closeCall();
    }
  }

  /* ======================= 启动 ======================= */
  document.addEventListener('click', handleClick);
  document.addEventListener('submit', handleSubmit);
  document.addEventListener('input', handleInput);
  document.addEventListener('keydown', handleKeydown);
  render();
})();
