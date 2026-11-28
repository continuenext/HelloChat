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

export function updateGroup(id: string, body: { name?: string; notice?: string }) {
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
