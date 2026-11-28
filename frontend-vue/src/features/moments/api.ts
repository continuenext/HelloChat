import { request } from '@/shared/api/http'
import type { FeedResponse, LikeResponse, Moment, MomentComment, MomentReport } from './types'

export function feed(beforeId?: string, limit = 20) {
  const params = new URLSearchParams({ limit: String(limit) })
  if (beforeId) params.set('beforeId', beforeId)
  return request<FeedResponse>(`/moments/feed?${params}`)
}

export function publish(body: { content: string; images: string[]; visibility: string; visibleUserIds?: string[] }) {
  return request<Moment>('/moments', { method: 'POST', body })
}

export function toggleLike(id: string) {
  return request<LikeResponse>(`/moments/${encodeURIComponent(id)}/like`, { method: 'POST' })
}

export function comment(id: string, content: string, parentId?: string, replyToUserId?: string) {
  return request<MomentComment>(`/moments/${encodeURIComponent(id)}/comments`, {
    method: 'POST',
    body: { content, parentId, replyToUserId }
  })
}

export function deleteMoment(id: string) {
  return request<void>(`/moments/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function deleteComment(momentId: string, commentId: string) {
  return request<void>(`/moments/${encodeURIComponent(momentId)}/comments/${encodeURIComponent(commentId)}`, {
    method: 'DELETE'
  })
}

export function search(keyword: string) {
  return request<FeedResponse>(`/moments/search?q=${encodeURIComponent(keyword)}&limit=30`)
}

export function report(id: string, reason: string) {
  return request<void>(`/moments/${encodeURIComponent(id)}/report`, {
    method: 'POST', body: { reason }
  })
}

export function uploadImage(file: File) {
  const form = new FormData()
  form.append('file', file)
  form.append('purpose', 'MOMENT_IMAGE')
  return request<{ url: string; objectKey: string; contentType: string; sizeBytes: number }>('/files/upload', {
    method: 'POST',
    body: form
  })
}

export function reports() {
  return request<MomentReport[]>('/moments/reports?status=0&limit=100')
}

export function handleReport(id: string, action: 'DISMISS' | 'DELETE') {
  return request<void>(`/moments/reports/${encodeURIComponent(id)}/handle`, {
    method: 'POST', body: { action }
  })
}
