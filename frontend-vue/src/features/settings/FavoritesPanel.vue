<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { request } from '@/shared/api/http'

interface Favorite {
  id: string
  conversationId: string
  messageId: string
  messageType: string
  content: string
  senderName?: string
  createdAt?: string
}

const emit = defineEmits<{ close: [] }>()
const items = ref<Favorite[]>([])
const loading = ref(false)
const error = ref('')

function preview(item: Favorite) {
  if (item.messageType === 'IMAGE') return '[图片]'
  if (item.messageType === 'FILE') {
    try {
      return '[文件] ' + (JSON.parse(item.content) as { fileName?: string }).fileName
    } catch {
      return '[文件]'
    }
  }
  if (item.messageType === 'REDPACKET') return '[红包]'
  return item.content
}

async function load() {
  loading.value = true
  try {
    items.value = (await request<Favorite[]>('/favorites')).map((item) => ({
      ...item,
      id: String(item.id),
      conversationId: String(item.conversationId),
      messageId: String(item.messageId)
    }))
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载收藏失败'
  } finally {
    loading.value = false
  }
}

async function remove(item: Favorite) {
  try {
    await request(`/favorites/${encodeURIComponent(item.id)}`, { method: 'DELETE' })
    items.value = items.value.filter((entry) => entry.id !== item.id)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}

onMounted(load)
</script>

<template>
  <div class="kb-modal-overlay" @click.self="emit('close')">
    <div class="kb-modal">
      <header><h3>我的收藏</h3><button @click="emit('close')">×</button></header>
      <div v-if="loading" class="vue-empty">加载中…</div>
      <div v-else-if="error" class="vue-empty error">{{ error }}</div>
      <div v-else-if="!items.length" class="vue-empty">还没有收藏</div>
      <div v-else class="favorite-list">
        <div v-for="item in items" :key="item.id" class="favorite-row">
          <span class="favorite-main">
            <span class="favorite-text">{{ preview(item) }}</span>
            <span class="favorite-meta">{{ item.senderName || '消息' }} · {{ item.messageType }}</span>
          </span>
          <button class="btn-soft sm danger" @click="remove(item)">删除</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.favorite-list { display: flex; flex-direction: column; gap: 4px; margin-top: 10px; }
.favorite-row { display: flex; align-items: center; gap: 10px; padding: 9px 4px; border-bottom: 1px solid var(--line); }
.favorite-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.favorite-text { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.favorite-meta { font-size: 10px; color: var(--muted); }
</style>
