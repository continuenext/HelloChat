import { request } from '@/shared/api/http'
import type { ChatMessage, Conversation, HistoryResponse } from './types'

export function listConversations() {
  return request<Conversation[]>('/conversations')
}

export function history(conversationId: string, beforeSeq?: number, limit = 30) {
  const query = new URLSearchParams({ limit: String(limit) })
  if (beforeSeq) query.set('beforeSeq', String(beforeSeq))
  return request<HistoryResponse>(`/conversations/${encodeURIComponent(conversationId)}/messages?${query}`)
}

export function sendMessage(conversationId: string, clientMsgId: string,
                            contentType: string, content: string) {
  return request<ChatMessage>(`/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: 'POST',
    body: { clientMsgId, contentType, content }
  })
}

export function sendText(conversationId: string, content: string, clientMsgId: string) {
  return sendMessage(conversationId, clientMsgId, 'TEXT', content)
}

export function uploadAttachment(file: File, kind: 'IMAGE' | 'FILE') {
  const form = new FormData()
  form.append('file', file)
  form.append('purpose', kind === 'IMAGE' ? 'CHAT_IMAGE' : 'CHAT_FILE')
  return request<{ url: string; objectKey: string; contentType: string; sizeBytes: number }>('/files/upload', {
    method: 'POST',
    body: form
  })
}

export function markRead(conversationId: string, seq: number) {
  if (seq <= 0) return Promise.resolve(null)
  return request<void>(`/conversations/${encodeURIComponent(conversationId)}/read`, {
    method: 'POST',
    body: { seq }
  })
}
