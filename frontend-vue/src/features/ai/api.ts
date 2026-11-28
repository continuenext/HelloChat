import { request, streamRequest } from '@/shared/api/http'
import type { AiChatResult, AiConversation, AiMessage, KbScope } from './types'

export function listConversations() {
  return request<AiConversation[]>('/ai/conversations?limit=50')
}

export function createConversation(title = '新对话') {
  return request<AiConversation>('/ai/conversations', { method: 'POST', body: { title } })
}

export function renameConversation(id: string, title: string) {
  return request<AiConversation>(`/ai/conversations/${encodeURIComponent(id)}`, {
    method: 'PATCH', body: { title }
  })
}

export function deleteConversation(id: string) {
  return request<void>(`/ai/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function conversationMessages(id: string, limit = 51, beforeId?: string) {
  const params = new URLSearchParams({ limit: String(limit) })
  if (beforeId) params.set('beforeId', beforeId)
  return request<AiMessage[]>(`/ai/conversations/${encodeURIComponent(id)}/messages?${params}`)
}

export function streamChat(
  sessionId: string,
  clientRequestId: string,
  message: string,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal
) {
  return streamRequest('/ai/chat/stream', { sessionId, clientRequestId, message }, onEvent, { signal })
}

export function cancelChat(sessionId: string) {
  return request<void>(`/ai/chat/cancel?sessionId=${encodeURIComponent(sessionId)}`, { method: 'POST' })
}

export function feedback(conversationId: string, messageId: string, value: string) {
  return request<AiMessage>(`/ai/conversations/${encodeURIComponent(conversationId)}` +
    `/messages/${encodeURIComponent(messageId)}/feedback`, {
    method: 'POST', body: { feedback: value }
  })
}

export function regenerate(conversationId: string) {
  return request<AiChatResult>(`/ai/conversations/${encodeURIComponent(conversationId)}/regenerate`, {
    method: 'POST'
  })
}

export function getScope(conversationId: string) {
  return request<KbScope>(`/ai/chat/scope?sessionId=${encodeURIComponent(conversationId)}`)
}

export function clearMessages(conversationId: string) {
  return request<void>(`/ai/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: 'DELETE'
  })
}
