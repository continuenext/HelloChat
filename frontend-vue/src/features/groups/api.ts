import { request } from '@/shared/api/http'
import type { GroupDetail, GroupMember } from './types'

export function createGroup(name: string, memberIds: string[]) {
  return request<GroupDetail>('/groups', {
    method: 'POST', body: { name, memberIds, joinMode: 'INVITE' }
  })
}

export function groupByConversation(conversationId: string) {
  return request<GroupDetail>(`/groups/conversation/${encodeURIComponent(conversationId)}`)
}

export function updateGroup(id: string, body: { name?: string; notice?: string; joinMode?: string; muteAll?: boolean; avatarUrl?: string; maxMembers?: number }) {
  return request<GroupDetail>(`/groups/${encodeURIComponent(id)}`, { method: 'PATCH', body })
}

export function addMembers(id: string, memberIds: string[]) {
  return request<GroupDetail>(`/groups/${encodeURIComponent(id)}/members`, {
    method: 'POST', body: { memberIds }
  })
}

export function removeMember(id: string, userId: string) {
  return request<void>(`/groups/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, {
    method: 'DELETE'
  })
}

export function setMemberRole(id: string, userId: string, role: string) {
  return request<GroupDetail>(`/groups/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}/role`, {
    method: 'PATCH', body: { role }
  })
}

export function dissolveGroup(id: string) {
  return request<void>(`/groups/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function searchFriends() {
  return request<Array<{
    userId: string
    username: string
    nickname?: string
    remark?: string
  }>>('/friends')
}

export function createInvite(id: string) {
  return request<{ code: string; url: string; qrDataUrl: string; expireAt: string; maxUses: number; usedCount: number }>(
    `/groups/${encodeURIComponent(id)}/invites`,
    { method: 'POST', body: { expireHours: 168, maxUses: 100 } }
  )
}

export function joinRequests(id: string) {
  return request<Array<{
    id: string
    userId: string
    username: string
    nickname?: string
    avatarUrl?: string
    message?: string
    status: number
    createdAt?: string
  }>>(`/groups/${encodeURIComponent(id)}/join-requests`)
}

export function approveJoin(id: string, requestId: string) {
  return request(`/groups/${encodeURIComponent(id)}/join-requests/${encodeURIComponent(requestId)}/approve`, {
    method: 'POST'
  })
}

export function rejectJoin(id: string, requestId: string) {
  return request(`/groups/${encodeURIComponent(id)}/join-requests/${encodeURIComponent(requestId)}/reject`, {
    method: 'POST'
  })
}

export function muteMember(id: string, userId: string, durationSeconds: number) {
  return request<GroupDetail>(`/groups/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}/mute`, {
    method: 'POST', body: { durationSeconds }
  })
}

export function unmuteMember(id: string, userId: string) {
  return request<GroupDetail>(`/groups/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}/mute`, {
    method: 'DELETE'
  })
}

export function transferOwner(id: string, userId: string) {
  return request<GroupDetail>(`/groups/${encodeURIComponent(id)}/owner`, {
    method: 'PATCH', body: { userId }
  })
}
