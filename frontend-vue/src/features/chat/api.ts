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
                            contentType: string, content: string, quoteMessageId?: string,
                            mentions: string[] = []) {
  return request<ChatMessage>(`/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: 'POST',
    body: { clientMsgId, contentType, content, quoteMessageId: quoteMessageId || null, mentions }
  })
}

export function sendText(conversationId: string, content: string, clientMsgId: string,
                         quoteMessageId?: string, mentions: string[] = []) {
  return sendMessage(conversationId, clientMsgId, 'TEXT', content, quoteMessageId, mentions)
}

export function recallMessage(conversationId: string, messageId: string) {
  return request<void>(`/conversations/${encodeURIComponent(conversationId)}` +
    `/messages/${encodeURIComponent(messageId)}/recall`, { method: 'POST' })
}

export function deleteMessages(conversationId: string, messageIds: string[]) {
  return request<number[]>(`/conversations/${encodeURIComponent(conversationId)}/messages/delete`, {
    method: 'POST', body: { messageIds }
  })
}

export function favoriteMessage(conversationId: string, messageId: string) {
  return request(`/conversations/${encodeURIComponent(conversationId)}` +
    `/messages/${encodeURIComponent(messageId)}/favorite`, { method: 'POST' })
}

export function forwardMessage(conversationId: string, messageId: string, targetConversationIds: string[]) {
  return request<ChatMessage[]>(`/conversations/${encodeURIComponent(conversationId)}` +
    `/messages/${encodeURIComponent(messageId)}/forward`, {
    method: 'POST',
    body: {
      requestId: `fwd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      targetConversationIds
    }
  })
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
