import { grad } from './dom.js';

export const LOCAL_KEY = 'hellochat_local_v1';
export const DELETED_MESSAGES_KEY = 'hellochat_deleted_messages_v1';

export function defaultAiMessages() {
  return [{
    id: 'ai_welcome', self: false, type: 'text', time: '10:02',
    text: '你好，我是 HelloChat AI 助手 👋\n我可以检索知识库、调用工具、使用 skills，并记住我们的对话。\n试试问我：「红包怎么防止超发？」'
  }];
}

export function defaultMoments() {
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

export function defaultLocal() {
  return {
    theme: 'light',
    aiMessages: defaultAiMessages(),
    moments: defaultMoments(),
    meEmoji: '🐳',
    notifications: true
  };
}

export function loadLocal() {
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
  } catch {
    return fallback;
  }
}

export function saveLocalData(local) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify({
      theme: local.theme,
      aiMessages: local.aiMessages,
      moments: local.moments,
      meEmoji: local.meEmoji,
      notifications: local.notifications
    }));
  } catch {
    // ignore
  }
}

export function loadDeletedMessages() {
  try {
    const parsed = JSON.parse(localStorage.getItem(DELETED_MESSAGES_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveDeletedMessagesData(deletedMessages) {
  try {
    localStorage.setItem(DELETED_MESSAGES_KEY, JSON.stringify(deletedMessages));
  } catch {
    // ignore
  }
}

export function messageStorageBucket(meId, chat) {
  const conversation = chat.serverId || chat.id || 'unknown';
  return String(meId || 'anon') + ':' + conversation;
}

export function messageKey(message) {
  if (!message) return '';
  return String(message.serverMsgId || message.id || '');
}
