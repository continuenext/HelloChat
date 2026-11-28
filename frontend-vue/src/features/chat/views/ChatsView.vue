<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useChatStore } from '@/features/chat/stores/chat'
import { useAuthStore } from '@/features/auth/stores/auth'
import { useRealtimeStore } from '@/features/realtime/store'
import AppIcon from '@/shared/ui/AppIcon.vue'
import type { ChatMessage } from '@/features/chat/types'

const chat = useChatStore()
const auth = useAuthStore()
const realtime = useRealtimeStore()
const search = ref('')
const draft = ref('')
const messagesBox = ref<HTMLElement | null>(null)
const mobileChatOpen = ref(false)

const filtered = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) return chat.conversations
  return chat.conversations.filter((item) => {
    const name = item.name || item.peer?.nickname || item.peer?.username || ''
    return name.toLowerCase().includes(keyword)
  })
})

function conversationName(item: typeof chat.conversations[number]) {
  return item.name || item.peer?.nickname || item.peer?.username || (String(item.type).toUpperCase() === 'GROUP' ? '群聊' : '会话')
}

function preview(item: typeof chat.conversations[number]) {
  if (!item.lastMessage) return '暂无消息'
  if (item.lastMessage.recalled) return '消息已撤回'
  if (item.lastMessage.type === 'IMAGE') return '[图片]'
  if (item.lastMessage.type === 'FILE') return '[文件]'
  if (item.lastMessage.type === 'REDPACKET') return '[红包]'
  return item.lastMessage.content || ''
}

function isSelf(message: ChatMessage) {
  return message.senderId === 'me' || String(message.senderId) === String(auth.profile?.id)
}

function messageText(message: ChatMessage) {
  if (message.recalled) return '消息已撤回'
  if (message.type === 'IMAGE') return '[图片]'
  if (message.type === 'FILE') return '[文件]'
  if (message.type === 'REDPACKET') return '[红包]'
  return message.content
}

function formatTime(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
}

function scrollToBottom() {
  nextTick(() => {
    const box = messagesBox.value
    if (box) box.scrollTop = box.scrollHeight
  })
}

function onConversation(item: typeof chat.conversations[number]) {
  mobileChatOpen.value = true
  if (String(item.conversationId) !== String(chat.activeId)) {
    chat.openConversation(String(item.conversationId)).then(scrollToBottom)
  }
}

async function send() {
  if (!draft.value.trim()) return
  const content = draft.value
  draft.value = ''
  try {
    await chat.send(content)
    scrollToBottom()
  } catch {
    draft.value = content
  }
}

watch(() => chat.messages.length, scrollToBottom)
onMounted(async () => {
  await chat.loadConversations()
  scrollToBottom()
})
</script>

<template>
  <section class="vue-chat" :class="{ 'mobile-chat-open': mobileChatOpen }">
    <aside class="list-panel">
      <header class="list-head">
        <div>
          <h2>消息</h2>
          <p>{{ chat.conversations.length }} 个会话 · {{ realtime.status === 'online' ? '实时在线' : (realtime.status === 'connecting' ? '连接中…' : '离线') }}</p>
        </div>
      </header>
      <div class="search-box">
        <AppIcon name="search" />
        <input v-model="search" placeholder="搜索会话">
      </div>
      <div class="list-content">
        <div v-if="chat.loading" class="vue-empty"><span class="kb-spinner" />加载会话…</div>
        <button v-for="item in filtered" :key="item.conversationId" class="conv-item"
                :class="{ active: String(item.conversationId) === String(chat.activeId) }"
                @click="onConversation(item)">
          <span class="conv-avatar">{{ conversationName(item).slice(0, 1) }}</span>
          <span class="conv-main">
            <span class="conv-name">{{ conversationName(item) }}</span>
            <span class="conv-preview">{{ preview(item) }}</span>
          </span>
          <span class="conv-side">
            <span class="conv-time">{{ formatTime(item.lastMessage?.createdAt) }}</span>
            <span v-if="item.unreadCount" class="conv-unread">{{ item.unreadCount }}</span>
          </span>
        </button>
        <div v-if="!chat.loading && !filtered.length" class="vue-empty">没有匹配的会话</div>
      </div>
    </aside>

    <main class="main-panel">
      <div v-if="!chat.activeConversation" class="vue-empty full">选择一个会话开始聊天</div>
      <div v-else class="chat-view">
        <header class="chat-head">
          <div class="chat-head-left">
            <button class="icon-btn mobile-back" aria-label="返回会话列表" @click="mobileChatOpen = false">‹</button>
            <div class="who">
              <div class="who-text">
                <div class="who-name">{{ chat.activeTitle }}</div>
                <div class="who-sub">{{ String(chat.activeConversation.type).toUpperCase() === 'GROUP' ? '群聊' : '单聊' }}</div>
              </div>
            </div>
          </div>
        </header>

        <div ref="messagesBox" class="messages">
          <button v-if="chat.messages.length >= 30" class="load-earlier" :disabled="chat.messagesLoading"
                  @click="chat.loadEarlier().then(scrollToBottom)">
            {{ chat.messagesLoading ? '加载中…' : '加载更早消息' }}
          </button>
          <div v-for="message in chat.messages" :key="message.id" class="msg-row" :class="{ self: isSelf(message) }">
            <div class="bubble-wrap">
              <div class="bubble" :class="{ recalled: message.recalled }">{{ messageText(message) }}</div>
              <span class="meta">{{ formatTime(message.createdAt) }}</span>
            </div>
          </div>
          <div v-if="!chat.messages.length && !chat.messagesLoading" class="vue-empty">还没有消息，打个招呼吧</div>
        </div>

        <div class="composer">
          <div class="composer-box">
            <textarea v-model="draft" rows="1" maxlength="4000" placeholder="输入消息，Enter 发送"
                      @keydown.enter.exact.prevent="send" />
            <button class="send-btn" :disabled="chat.sending || !draft.trim()" title="发送" @click="send">
              <AppIcon name="send" />
            </button>
          </div>
        </div>
      </div>
    </main>
  </section>
</template>

<style scoped>
.vue-chat {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  min-width: 0;
  height: 100vh;
}
.vue-chat .list-panel { border-right: 1px solid var(--line); }
.vue-chat .main-panel { min-width: 0; }
.conv-item {
  width: 100%; display: flex; align-items: center; gap: 10px;
  padding: 10px 12px; border: 0; background: transparent; text-align: left;
  color: var(--text); cursor: pointer; border-radius: 10px;
}
.conv-item:hover { background: var(--panel-2); }
.conv-item.active { background: rgba(79, 124, 255, .1); }
.conv-avatar {
  width: 38px; height: 38px; border-radius: 12px; flex: none;
  display: grid; place-items: center; color: #fff; font-weight: 700;
  background: linear-gradient(135deg, #7aa2ff, #a78bfa);
}
.conv-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 3px; }
.conv-name { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.conv-preview { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.conv-side { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex: none; }
.conv-time { font-size: 10px; color: var(--muted); }
.conv-unread { min-width: 16px; height: 16px; padding: 0 4px; border-radius: 8px; background: var(--danger); color: #fff; font-size: 9px; display: grid; place-items: center; }
.vue-empty { padding: 22px 12px; text-align: center; color: var(--muted); font-size: 12px; display: flex; align-items: center; justify-content: center; gap: 6px; }
.vue-empty.full { height: 100%; font-size: 13px; }
.load-earlier { align-self: center; border: 1px solid var(--line); background: var(--panel); color: var(--muted); border-radius: 8px; padding: 4px 10px; font-size: 11px; cursor: pointer; }
.chat-view { height: 100%; display: flex; flex-direction: column; min-width: 0; }
.chat-view .messages { flex: 1; overflow-y: auto; }
.chat-view .composer { flex: none; }
</style>
