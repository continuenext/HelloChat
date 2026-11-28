import { ref } from 'vue'
import { defineStore } from 'pinia'
import * as groupApi from '@/features/groups/api'
import type { GroupDetail } from '@/features/groups/types'

export const useGroupStore = defineStore('group', () => {
  const detail = ref<GroupDetail | null>(null)
  const loading = ref(false)
  const error = ref('')

  function normalize(group: GroupDetail): GroupDetail {
    return {
      ...group,
      id: String(group.id),
      conversationId: String(group.conversationId),
      ownerId: String(group.ownerId),
      members: (group.members || []).map((member) => ({
        ...member,
        userId: String(member.userId)
      }))
    }
  }

  async function load(conversationId: string) {
    loading.value = true
    error.value = ''
    try {
      detail.value = normalize(await groupApi.groupByConversation(conversationId))
    } catch (e) {
      error.value = e instanceof Error ? e.message : '加载群资料失败'
    } finally {
      loading.value = false
    }
  }

  async function update(body: { name?: string; notice?: string; joinMode?: string; muteAll?: boolean; avatarUrl?: string; maxMembers?: number }) {
    if (!detail.value) return
    detail.value = normalize(await groupApi.updateGroup(detail.value.id, body))
  }

  async function addMembers(memberIds: string[]) {
    if (!detail.value || !memberIds.length) return
    detail.value = normalize(await groupApi.addMembers(detail.value.id, memberIds))
  }

  async function removeMember(userId: string) {
    if (!detail.value) return
    await groupApi.removeMember(detail.value.id, userId)
    detail.value.members = detail.value.members.filter((member) => member.userId !== String(userId))
    detail.value.memberCount = detail.value.members.length
  }

  async function setRole(userId: string, role: string) {
    if (!detail.value) return
    detail.value = normalize(await groupApi.setMemberRole(detail.value.id, userId, role))
  }

  async function dissolve() {
    if (!detail.value) return
    await groupApi.dissolveGroup(detail.value.id)
    detail.value = null
  }

  async function invite() {
    if (!detail.value) return null
    return groupApi.createInvite(detail.value.id)
  }

  async function requests() {
    if (!detail.value) return []
    return groupApi.joinRequests(detail.value.id)
  }

  async function approve(requestId: string) {
    if (!detail.value) return
    await groupApi.approveJoin(detail.value.id, requestId)
  }

  async function reject(requestId: string) {
    if (!detail.value) return
    await groupApi.rejectJoin(detail.value.id, requestId)
  }

  async function mute(userId: string, seconds: number) {
    if (!detail.value) return
    detail.value = normalize(await groupApi.muteMember(detail.value.id, userId, seconds))
  }

  async function unmute(userId: string) {
    if (!detail.value) return
    detail.value = normalize(await groupApi.unmuteMember(detail.value.id, userId))
  }

  async function transfer(userId: string) {
    if (!detail.value) return
    detail.value = normalize(await groupApi.transferOwner(detail.value.id, userId))
  }

  return {
    detail, loading, error, load, update, addMembers, removeMember, setRole, dissolve,
    invite, requests, approve, reject, mute, unmute, transfer
  }
})