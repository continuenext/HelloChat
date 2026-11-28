import { request } from '@/shared/api/http'
import type { NotificationItem } from './types'

export function listNotifications(limit = 50) {
  return request<NotificationItem[]>(`/notifications?limit=${limit}`)
}

export function unreadCount() {
  return request<{ count: number }>('/notifications/unread-count')
}

export function markRead(id: string) {
  return request<void>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' })
}

export function markAllRead() {
  return request<void>('/notifications/read-all', { method: 'POST' })
}
