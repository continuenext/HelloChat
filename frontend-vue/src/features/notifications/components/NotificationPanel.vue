<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useNotificationStore } from '@/features/notifications/store'
import { useChatStore } from '@/features/chat/stores/chat'
import { request } from '@/shared/api/http'

const emit = defineEmits<{ close: [] }>()
const notifications = useNotificationStore()
const router = useRouter()
const chat = useChatStore()

function formatTime(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

async function open(item: Parameters<typeof notifications.read>[0]) {
  await notifications.read(item).catch(() => null)
  emit('close')
  const type = item.type || ''
  if (type === 'FRIEND_REQUEST' || type === 'FRIEND_ACCEPTED') {
    await router.push({ name: 'contacts', query: { tab: 'requests' } })
    return
  }
  if (type.startsWith('MOMENT_')) {
    await router.push({ name: 'moments' })
    return
  }
  if (type.startsWith('GROUP_') && item.payload) {
    try {
      const detail = await request<{ conversationId: string }>(`/groups/${encodeURIComponent(item.payload)}`)
      await router.push({ name: 'chats' })
      await chat.loadConversations()
      await chat.openConversation(String(detail.conversationId))
    } catch {
      await router.push({ name: 'chats' })
    }
  }
}

onMounted(() => notifications.load())
</script>

<template>
  <div class="notify-overlay" @click.self="emit('close')">
    <aside class="notify-panel">
      <header>
        <div><h3>通知</h3><p>{{ notifications.unread }} 条未读</p></div>
        <div class="notify-head-actions">
          <button class="btn-soft sm" :disabled="!notifications.unread" @click="notifications.readAll()">全部已读</button>
          <button class="notify-close" @click="emit('close')">×</button>
        </div>
      </header>
      <div class="notify-list">
        <div v-if="notifications.loading" class="vue-empty">加载中…</div>
        <div v-else-if="notifications.error" class="vue-empty error">{{ notifications.error }}</div>
        <div v-else-if="!notifications.items.length" class="vue-empty">暂无通知</div>
        <button v-for="item in notifications.items" :key="item.id" class="notify-item"
                :class="{ unread: !item.read }" @click="open(item)">
          <span class="notify-dot" />
          <span class="notify-main">
            <span class="notify-title">{{ item.title }}</span>
            <span class="notify-content">{{ item.content }}</span>
            <span class="notify-time">{{ formatTime(item.createdAt) }}</span>
          </span>
        </button>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.notify-overlay { position: fixed; inset: 0; z-index: 100; background: rgba(8,12,20,.36); display: flex; justify-content: flex-end; }
.notify-panel { width: min(380px, 92vw); height: 100%; background: var(--panel); border-left: 1px solid var(--line); display: flex; flex-direction: column; box-shadow: var(--shadow-lg); }
.notify-panel header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 18px 16px 12px; border-bottom: 1px solid var(--line); }
.notify-panel h3 { margin: 0; font-size: 17px; }
.notify-panel p { margin: 4px 0 0; color: var(--muted); font-size: 11px; }
.notify-head-actions { display: flex; align-items: center; gap: 6px; }
.notify-close { border: 0; background: transparent; color: var(--muted); font-size: 22px; cursor: pointer; }
.notify-list { flex: 1; overflow-y: auto; padding: 6px 10px; }
.notify-item { width: 100%; display: flex; gap: 8px; border: 0; background: transparent; color: var(--text); text-align: left; padding: 11px 8px; border-radius: 10px; cursor: pointer; }
.notify-item:hover { background: var(--panel-2); }
.notify-dot { width: 7px; height: 7px; border-radius: 50%; margin-top: 6px; flex: none; background: transparent; }
.notify-item.unread .notify-dot { background: var(--danger); }
.notify-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.notify-title { font-size: 13px; font-weight: 600; }
.notify-content { font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.notify-time { font-size: 10px; color: var(--muted); }
</style>
