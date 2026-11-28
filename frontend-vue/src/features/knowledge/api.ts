import { request } from '@/shared/api/http'
import type { KbAclEntry, KbDocument, KbDocumentVersion, KbTree } from './types'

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

export function updateKb(kbId: string, name: string) {
  return request(`/ai/kbs/${encodeURIComponent(kbId)}`, { method: 'PATCH', body: { name } })
}

export function deleteKb(kbId: string) {
  return request<void>(`/ai/kbs/${encodeURIComponent(kbId)}`, { method: 'DELETE' })
}

export function renameFolder(kbId: string, folderId: string, name: string) {
  return request(`/ai/kbs/${encodeURIComponent(kbId)}/folders/${encodeURIComponent(folderId)}`, {
    method: 'PATCH', body: { name }
  })
}

export function deleteFolder(kbId: string, folderId: string) {
  return request<void>(`/ai/kbs/${encodeURIComponent(kbId)}/folders/${encodeURIComponent(folderId)}`, {
    method: 'DELETE'
  })
}

export function createKb(name: string) {
  return request('/ai/kbs', { method: 'POST', body: { name, scope: 'PERSONAL' } })
}

export function moveDocument(kbId: string, documentId: string, folderId?: string) {
  return request<KbDocument>(`/ai/kbs/${encodeURIComponent(kbId)}/documents/${encodeURIComponent(documentId)}/folder`, {
    method: 'PATCH', body: { folderId: folderId || 0 }
  })
}

export function documentVersions(kbId: string, documentId: string) {
  return request<KbDocumentVersion[]>(`/ai/kbs/${encodeURIComponent(kbId)}` +
    `/documents/${encodeURIComponent(documentId)}/versions`)
}

export function uploadVersion(kbId: string, documentId: string, file: File, title?: string) {
  const form = new FormData()
  form.append('file', file)
  if (title) form.append('title', title)
  return request<KbDocument>(`/ai/kbs/${encodeURIComponent(kbId)}` +
    `/documents/${encodeURIComponent(documentId)}/versions`, { method: 'POST', body: form })
}

export function restoreVersion(kbId: string, documentId: string, version: number) {
  return request<KbDocument>(`/ai/kbs/${encodeURIComponent(kbId)}` +
    `/documents/${encodeURIComponent(documentId)}/versions/${version}/restore`, { method: 'POST' })
}

export function kbAcl(kbId: string) {
  return request<KbAclEntry[]>(`/ai/kbs/${encodeURIComponent(kbId)}/acl`)
}

export function grantAcl(kbId: string, username: string, permission: string) {
  return request<KbAclEntry>(`/ai/kbs/${encodeURIComponent(kbId)}/acl`, {
    method: 'POST', body: { username, permission }
  })
}

export function revokeAcl(kbId: string, userId: string) {
  return request<void>(`/ai/kbs/${encodeURIComponent(kbId)}/acl/${encodeURIComponent(userId)}`, {
    method: 'DELETE'
  })
}
