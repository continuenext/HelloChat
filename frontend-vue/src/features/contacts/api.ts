import { request } from '@/shared/api/http'
import type { BlacklistUser, Friend, FriendRequest, FriendTag, SearchUser } from './types'

export function friends() {
  return request<Friend[]>('/friends')
}

export function incomingRequests() {
  return request<FriendRequest[]>('/friends/requests')
}

export function searchUsers(keyword: string) {
  return request<SearchUser[]>(`/users/search?keyword=${encodeURIComponent(keyword)}`)
}

export function sendFriendRequest(toUserId: string, message: string) {
  return request<void>('/friends/requests', { method: 'POST', body: { toUserId, message } })
}

export function acceptRequest(id: string) {
  return request<void>(`/friends/requests/${encodeURIComponent(id)}/accept`, { method: 'POST' })
}

export function rejectRequest(id: string) {
  return request<void>(`/friends/requests/${encodeURIComponent(id)}/reject`, { method: 'POST' })
}

export function updateFriend(friendUserId: string, body: { remark?: string; starred?: boolean }) {
  return request<void>(`/friends/${encodeURIComponent(friendUserId)}`, { method: 'PATCH', body })
}

export function deleteFriend(friendUserId: string) {
  return request<void>(`/friends/${encodeURIComponent(friendUserId)}`, { method: 'DELETE' })
}

export function blacklist() {
  return request<BlacklistUser[]>('/blacklist')
}

export function block(userId: string) {
  return request<void>(`/blacklist/${encodeURIComponent(userId)}`, { method: 'POST' })
}

export function unblock(userId: string) {
  return request<void>(`/blacklist/${encodeURIComponent(userId)}`, { method: 'DELETE' })
}

export function tags() {
  return request<FriendTag[]>('/friend-tags')
}

export function createTag(name: string) {
  return request<FriendTag>('/friend-tags', { method: 'POST', body: { name } })
}

export function deleteTag(id: string) {
  return request<void>(`/friend-tags/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function setFriendTags(friendUserId: string, tagIds: string[]) {
  return request<void>(`/friends/${encodeURIComponent(friendUserId)}/tags`, {
    method: 'PUT', body: { tagIds }
  })
}
