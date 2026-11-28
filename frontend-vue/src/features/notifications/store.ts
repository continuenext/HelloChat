import { ref } from 'vue'
import { defineStore } from 'pinia'
import * as notifyApi from './api'
import type { NotificationItem } from './types'

export const useNotificationStore = defineStore('notifications', () => {
  const items = ref<NotificationItem[]>([])
  const unread = ref(0)
  const loading = ref(false)
  const error = ref('')

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const list = await notifyApi.listNotifications()
      items.value = list.map((item) => ({ ...item, id: String(item.id) }))
      unread.value = items.value.filter((item) => !item.read).length
    } catch (e) {
      error.value = e instanceof Error ? e.message : '加载通知失败'
    } finally {
      loading.value = false
    }
  }

  async function refreshUnread() {
    try {
      const result = await notifyApi.unreadCount()
      unread.value = Number(result.count || 0)
    } catch {
      // 通知计数失败不影响主流程
    }
  }

  async function read(item: NotificationItem) {
    if (item.read) return
    await notifyApi.markRead(item.id)
    item.read = true
    unread.value = Math.max(0, unread.value - 1)
  }

  async function readAll() {
    await notifyApi.markAllRead()
    items.value.forEach((item) => { item.read = true })
    unread.value = 0
  }

  function increment() {
    unread.value += 1
  }

  return { items, unread, loading, error, load, refreshUnread, read, readAll, increment }
})
