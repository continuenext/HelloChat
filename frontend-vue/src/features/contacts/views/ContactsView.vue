<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { request } from '@/shared/api/http'
import AppIcon from '@/shared/ui/AppIcon.vue'

interface Friend {
  userId: string
  username: string
  nickname?: string
  avatarUrl?: string
  signature?: string
  remark?: string
  starred?: boolean
  presence?: string
}

const friends = ref<Friend[]>([])
const search = ref('')
const loading = ref(false)
const error = ref('')

function name(item: Friend) {
  return item.remark || item.nickname || item.username
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    friends.value = await request<Friend[]>('/friends')
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载通讯录失败'
  } finally {
    loading.value = false
  }
}

const filtered = () => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) return friends.value
  return friends.value.filter((item) => name(item).toLowerCase().includes(keyword))
}

onMounted(load)
</script>

<template>
  <section class="vue-page">
    <header class="page-head">
      <div>
        <h1>通讯录</h1>
        <p>{{ friends.length }} 位联系人</p>
      </div>
      <div class="search-box">
        <AppIcon name="search" />
        <input v-model="search" placeholder="搜索联系人">
      </div>
    </header>
    <div class="page-body">
      <div v-if="loading" class="vue-empty">加载中…</div>
      <div v-else-if="error" class="vue-empty error">{{ error }}</div>
      <div v-else-if="!filtered().length" class="vue-empty">没有匹配的联系人</div>
      <div v-for="item in filtered()" :key="item.userId" class="contact-row">
        <span class="contact-avatar">{{ name(item).slice(0, 1) }}</span>
        <span class="contact-main">
          <span class="contact-name">{{ name(item) }} <small v-if="item.starred">★</small></span>
          <span class="contact-sub">{{ item.signature || item.username }}</span>
        </span>
        <span class="contact-presence" :class="{ online: item.presence === 'ONLINE' }">
          {{ item.presence === 'ONLINE' ? '在线' : '离线' }}
        </span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.contact-row { display: flex; align-items: center; gap: 12px; padding: 12px; border-bottom: 1px solid var(--line); }
.contact-avatar { width: 42px; height: 42px; border-radius: 13px; display: grid; place-items: center; color: #fff; font-weight: 700; background: linear-gradient(135deg, #7aa2ff, #a78bfa); flex: none; }
.contact-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
.contact-name { font-size: 14px; font-weight: 600; }
.contact-name small { color: var(--warning); font-size: 11px; }
.contact-sub { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.contact-presence { font-size: 11px; color: var(--muted); }
.contact-presence.online { color: var(--green); }
</style>
