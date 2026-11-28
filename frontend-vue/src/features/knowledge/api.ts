import { request } from '@/shared/api/http'
import type { KbDocument, KbTree } from './types'

export function myTree() {
  return request<KbTree[]>('/ai/my-knowledge')
}

export function documents(kbId: string) {
  return request<KbDocument[]>(`/ai/kbs/${encodeURIComponent(kbId)}/documents`)
}

export function createFolder(kbId: string, name: string, parentId?: string) {
  return request(`/ai/kbs/${encodeURIComponent(kbId)}/folders`, {
    method: 'POST', body: { name, parentId: parentId || null }
  })
}

export function uploadDocument(kbId: string, file: File, folderId?: string, title?: string) {
  const form = new FormData()
  form.append('file', file)
  if (folderId) form.append('folderId', folderId)
  if (title) form.append('title', title)
  return request<KbDocument>(`/ai/kbs/${encodeURIComponent(kbId)}/documents`, {
    method: 'POST', body: form
  })
}

export function deleteDocument(kbId: string, documentId: string) {
  return request<void>(`/ai/kbs/${encodeURIComponent(kbId)}/documents/${encodeURIComponent(documentId)}`, {
    method: 'DELETE'
  })
}

export function reindexDocument(kbId: string, documentId: string) {
  return request<KbDocument>(`/ai/kbs/${encodeURIComponent(kbId)}/documents/${encodeURIComponent(documentId)}/reindex`, {
    method: 'POST'
  })
}

export function createKb(name: string) {
  return request('/ai/kbs', { method: 'POST', body: { name, scope: 'PERSONAL' } })
}
