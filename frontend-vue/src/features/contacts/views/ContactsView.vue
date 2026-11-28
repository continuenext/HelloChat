<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useContactsStore } from '@/features/contacts/stores/contacts'
import AppIcon from '@/shared/ui/AppIcon.vue'
import type { Friend, FriendRequest } from '@/features/contacts/types'
import TagManager from '@/features/contacts/TagManager.vue'
import FriendTagsModal from '@/features/contacts/FriendTagsModal.vue'

const contacts = useContactsStore()
const route = useRoute()
const tab = ref<'friends' | 'requests' | 'blacklist'>('friends')
const keyword = ref('')
const searchOpen = ref(false)
const sentTo = ref<Set<string>>(new Set())
const tagManagerOpen = ref(false)
const tagFriend = ref<Friend | null>(null)

const friendList = computed(() => {
  const value = keyword.value.trim().toLowerCase()
  const list = contacts.friends
  if (tab.value !== 'friends' || !value) return list
  return list.filter((friend) => displayName(friend).toLowerCase().includes(value))
})

function displayName(friend: Friend) {
  return friend.remark || friend.nickname || friend.username
}

function requestName(request: FriendRequest) {
  return request.fromUser.nickname || request.fromUser.username
}

async function search() {
  searchOpen.value = Boolean(keyword.value.trim())
  if (searchOpen.value) await contacts.search(keyword.value)
}

async function add(userId: string) {
  try {
    await contacts.addFriend(userId, '你好，我想加你为好友')
    sentTo.value = new Set(sentTo.value).add(userId)
    window.alert('好友申请已发送')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '发送失败')
  }
}

async function accept(request: FriendRequest) {
  try {
    await contacts.accept(request)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '操作失败')
  }
}

async function reject(request: FriendRequest) {
  try {
    await contacts.reject(request)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '操作失败')
  }
}

async function remark(friend: Friend) {
  const value = window.prompt('设置备注', friend.remark || '')
  if (value === null) return
  try {
    await contacts.setRemark(friend, value.trim())
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '设置失败')
  }
}

async function star(friend: Friend) {
  try {
    await contacts.toggleStar(friend)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '操作失败')
  }
}

async function remove(friend: Friend) {
  if (!window.confirm(`删除好友「${displayName(friend)}」？`)) return
  try {
    await contacts.removeFriend(friend)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}

async function block(friend: Friend) {
  if (!window.confirm(`拉黑「${displayName(friend)}」？`)) return
  try {
    await contacts.blockFriend(friend)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '拉黑失败')
  }
}

async function unblock(userId: string) {
  const user = contacts.blacklist.find((item) => item.userId === userId)
  if (!user || !window.confirm('移出黑名单？')) return
  try {
    await contacts.unblockUser(user)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '操作失败')
  }
}

onMounted(() => {
  if (route.query.tab === 'requests') tab.value = 'requests'
  contacts.load()
})

watch(() => route.query.tab, (value) => {
  if (value === 'requests') tab.value = 'requests'
})
</script>

<template>
  <section class="vue-page">
    <header class="page-head">
      <div>
        <h1>通讯录</h1>
        <p>{{ contacts.friends.length }} 位联系人 · {{ contacts.requests.length }} 个新申请</p>
      </div>
      <div class="header-tools">
        <button class="btn-soft sm" @click="tagManagerOpen = true">标签管理</button>
        <div class="search-box">
          <AppIcon name="search" />
          <input v-model="keyword" placeholder="搜索好友或用户" @keyup.enter="search" @input="search">
        </div>
      </div>
    </header>

    <div class="contact-tabs">
      <button :class="{ active: tab === 'friends' }" @click="tab = 'friends'">好友</button>
      <button :class="{ active: tab === 'requests' }" @click="tab = 'requests'">
        新朋友 <span v-if="contacts.requests.length" class="tab-badge">{{ contacts.requests.length }}</span>
      </button>
      <button :class="{ active: tab === 'blacklist' }" @click="tab = 'blacklist'">黑名单</button>
    </div>

    <div class="page-body contact-body">
      <div v-if="contacts.loading" class="vue-empty">加载中…</div>
      <div v-else-if="contacts.error" class="vue-empty error">{{ contacts.error }}</div>

      <template v-else-if="tab === 'friends'">
        <div v-if="searchOpen && keyword.trim()" class="search-panel">
          <h3>搜索用户</h3>
          <div v-if="contacts.searching" class="vue-empty">搜索中…</div>
          <div v-else-if="!contacts.searchResults.length" class="vue-empty">没有找到用户</div>
          <div v-for="user in contacts.searchResults" :key="user.id" class="contact-row">
            <span class="contact-avatar">{{ (user.nickname || user.username).slice(0, 1) }}</span>
            <span class="contact-main">
              <span class="contact-name">{{ user.nickname || user.username }}</span>
              <span class="contact-sub">@{{ user.username }} · {{ user.signature || '暂无签名' }}</span>
            </span>
            <button class="btn-soft sm" :disabled="sentTo.has(user.id)" @click="add(user.id)">
              {{ sentTo.has(user.id) ? '已申请' : '加好友' }}
            </button>
          </div>
        </div>

        <div v-for="friend in friendList" :key="friend.userId" class="contact-row">
          <span class="contact-avatar">{{ displayName(friend).slice(0, 1) }}</span>
          <span class="contact-main">
            <span class="contact-name">
              {{ displayName(friend) }}
              <small v-if="friend.starred" class="star">★</small>
            </span>
            <span class="contact-sub">{{ friend.signature || '@' + friend.username }}</span>
            <span v-if="friend.tags?.length" class="friend-tags">
              <span v-for="tag in friend.tags" :key="tag.id">{{ tag.name }}</span>
            </span>
          </span>
          <span class="contact-presence" :class="{ online: friend.presence === 'ONLINE' }">
            {{ friend.presence === 'ONLINE' ? '在线' : '离线' }}
          </span>
          <span class="contact-actions">
            <button @click="star(friend)">{{ friend.starred ? '取消星标' : '星标' }}</button>
            <button @click="remark(friend)">备注</button>
            <button @click="tagFriend = friend">标签</button>
            <button @click="block(friend)">拉黑</button>
            <button class="danger" @click="remove(friend)">删除</button>
          </span>
        </div>
        <div v-if="!friendList.length" class="vue-empty">没有联系人</div>
      </template>

      <template v-else-if="tab === 'requests'">
        <div v-for="request in contacts.requests" :key="request.id" class="contact-row">
          <span class="contact-avatar">{{ requestName(request).slice(0, 1) }}</span>
          <span class="contact-main">
            <span class="contact-name">{{ requestName(request) }}</span>
            <span class="contact-sub">{{ request.message || '请求添加你为好友' }}</span>
          </span>
          <button class="btn-primary sm" @click="accept(request)">接受</button>
          <button class="btn-soft sm" @click="reject(request)">拒绝</button>
        </div>
        <div v-if="!contacts.requests.length" class="vue-empty">没有新的好友申请</div>
      </template>

      <template v-else>
        <div v-for="user in contacts.blacklist" :key="user.userId" class="contact-row">
          <span class="contact-avatar">{{ (user.nickname || user.username).slice(0, 1) }}</span>
          <span class="contact-main">
            <span class="contact-name">{{ user.nickname || user.username }}</span>
            <span class="contact-sub">@{{ user.username }}</span>
          </span>
          <button class="btn-soft sm" @click="unblock(user.userId)">移出黑名单</button>
        </div>
        <div v-if="!contacts.blacklist.length" class="vue-empty">黑名单为空</div>
      </template>
    </div>
    <TagManager v-if="tagManagerOpen" @close="tagManagerOpen = false" />
    <FriendTagsModal v-if="tagFriend" :friend="tagFriend" @close="tagFriend = null" />
  </section>
</template>

<style scoped>
.contact-tabs { display: flex; gap: 4px; padding: 8px 28px 0; border-bottom: 1px solid var(--line); background: var(--panel); }
.contact-tabs button { border: 0; background: transparent; color: var(--muted); padding: 9px 12px; font-size: 13px; cursor: pointer; border-bottom: 2px solid transparent; }
.contact-tabs button.active { color: var(--primary); border-bottom-color: var(--primary); font-weight: 600; }
.tab-badge { display: inline-grid; place-items: center; min-width: 15px; height: 15px; padding: 0 4px; margin-left: 3px; border-radius: 8px; background: var(--danger); color: #fff; font-size: 9px; }
.contact-body { padding-top: 10px; }
.contact-row { display: flex; align-items: center; gap: 12px; padding: 12px; border-bottom: 1px solid var(--line); }
.contact-avatar { width: 42px; height: 42px; border-radius: 13px; display: grid; place-items: center; color: #fff; font-weight: 700; background: linear-gradient(135deg, #7aa2ff, #a78bfa); flex: none; }
.contact-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
.contact-name { font-size: 14px; font-weight: 600; }
.star { color: var(--warning); font-size: 11px; }
.contact-sub { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.contact-presence { font-size: 11px; color: var(--muted); }
.header-tools { display: flex; align-items: center; gap: 8px; }
.friend-tags { display: flex; gap: 4px; flex-wrap: wrap; }
.friend-tags span { font-size: 9px; color: var(--primary); background: rgba(79,124,255,.1); padding: 1px 5px; border-radius: 999px; }
.contact-presence.online { color: var(--green); }
.contact-actions { display: none; gap: 4px; flex: none; }
.contact-row:hover .contact-actions { display: flex; }
.contact-actions button { border: 0; background: transparent; color: var(--muted); font-size: 11px; cursor: pointer; }
.contact-actions button:hover { color: var(--primary); }
.contact-actions button.danger { color: var(--danger); }
.search-panel { border: 1px solid var(--line); border-radius: 12px; background: var(--panel); padding: 10px; margin-bottom: 12px; }
.search-panel h3 { margin: 4px 6px 8px; font-size: 13px; }
@media (max-width: 900px) {
  .contact-tabs { padding: 6px 14px 0; overflow-x: auto; }
  .contact-actions { display: flex; flex-wrap: wrap; }
  .contact-presence { display: none; }
}
</style>
