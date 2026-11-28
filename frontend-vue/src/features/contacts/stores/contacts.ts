import { ref } from 'vue'
import { defineStore } from 'pinia'
import * as contactApi from '@/features/contacts/api'
import type { BlacklistUser, Friend, FriendRequest, FriendTag, SearchUser } from '@/features/contacts/types'

export const useContactsStore = defineStore('contacts', () => {
  const friends = ref<Friend[]>([])
  const requests = ref<FriendRequest[]>([])
  const blacklist = ref<BlacklistUser[]>([])
  const searchResults = ref<SearchUser[]>([])
  const tags = ref<FriendTag[]>([])
  const loading = ref(false)
  const searching = ref(false)
  const error = ref('')

  function normalizeFriend(friend: Friend): Friend {
    return {
      ...friend,
      userId: String(friend.userId),
      tags: (friend.tags || []).map((tag) => ({ ...tag, id: String(tag.id) }))
    }
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const [friendList, requestList, blocked, tagList] = await Promise.all([
        contactApi.friends(),
        contactApi.incomingRequests(),
        contactApi.blacklist(),
        contactApi.tags().catch(() => [])
      ])
      friends.value = friendList.map(normalizeFriend)
      requests.value = requestList.map((item) => ({
        ...item,
        id: String(item.id),
        fromUser: { ...item.fromUser, id: String(item.fromUser.id) }
      }))
      blacklist.value = blocked.map((item) => ({ ...item, userId: String(item.userId) }))
      tags.value = tagList.map((tag) => ({ ...tag, id: String(tag.id) }))
    } catch (e) {
      error.value = e instanceof Error ? e.message : '加载通讯录失败'
    } finally {
      loading.value = false
    }
  }

  async function search(keyword: string) {
    const value = keyword.trim()
    if (!value) {
      searchResults.value = []
      return
    }
    searching.value = true
    try {
      searchResults.value = (await contactApi.searchUsers(value)).map((user) => ({
        ...user,
        id: String(user.id)
      }))
    } finally {
      searching.value = false
    }
  }

  async function addFriend(userId: string, message = '') {
    await contactApi.sendFriendRequest(userId, message)
  }

  async function accept(request: FriendRequest) {
    await contactApi.acceptRequest(request.id)
    requests.value = requests.value.filter((item) => item.id !== request.id)
    await load()
  }

  async function reject(request: FriendRequest) {
    await contactApi.rejectRequest(request.id)
    requests.value = requests.value.filter((item) => item.id !== request.id)
  }

  async function setRemark(friend: Friend, remark: string) {
    await contactApi.updateFriend(friend.userId, { remark })
    friend.remark = remark
  }

  async function toggleStar(friend: Friend) {
    const starred = !friend.starred
    await contactApi.updateFriend(friend.userId, { starred })
    friend.starred = starred
  }

  async function removeFriend(friend: Friend) {
    await contactApi.deleteFriend(friend.userId)
    friends.value = friends.value.filter((item) => item.userId !== friend.userId)
  }

  async function blockFriend(friend: Friend) {
    await contactApi.block(friend.userId)
    friends.value = friends.value.filter((item) => item.userId !== friend.userId)
    await load()
  }

  async function unblockUser(user: BlacklistUser) {
    await contactApi.unblock(user.userId)
    blacklist.value = blacklist.value.filter((item) => item.userId !== user.userId)
  }

  async function createTag(name: string) {
    const tag = await contactApi.createTag(name)
    tags.value = tags.value.concat({ ...tag, id: String(tag.id) })
  }

  async function deleteTag(tag: FriendTag) {
    await contactApi.deleteTag(tag.id)
    tags.value = tags.value.filter((item) => item.id !== tag.id)
    friends.value.forEach((friend) => {
      friend.tags = (friend.tags || []).filter((item) => item.id !== tag.id)
    })
  }

  async function setTags(friend: Friend, tagIds: string[]) {
    await contactApi.setFriendTags(friend.userId, tagIds)
    friend.tags = tags.value.filter((tag) => tagIds.includes(tag.id))
  }

  return {
    friends, requests, blacklist, searchResults, tags, loading, searching, error,
    load, search, addFriend, accept, reject, setRemark, toggleStar, removeFriend,
    blockFriend, unblockUser, createTag, deleteTag, setTags
  }
})
