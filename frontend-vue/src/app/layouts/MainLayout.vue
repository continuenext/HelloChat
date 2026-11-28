<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '@/shared/ui/AppIcon.vue'
import { useAuthStore } from '@/features/auth/stores/auth'
import { useRealtimeStore } from '@/features/realtime/store'
import { useNotificationStore } from '@/features/notifications/store'
import NotificationPanel from '@/features/notifications/components/NotificationPanel.vue'
import JoinGroupDialog from '@/features/groups/JoinGroupDialog.vue'
import { useChatStore } from '@/features/chat/stores/chat'
import { useSessionGuard } from '@/app/guards/useSessionGuard'

const auth = useAuthStore()
const realtime = useRealtimeStore()
const notifications = useNotificationStore()
const notificationsOpen = ref(false)
const inviteCode = ref('')
const chat = useChatStore()
useSessionGuard()
const router = useRouter()
const route = useRoute()
const theme = ref<'light' | 'dark'>('light')

const navItems = [
  { name: 'chats', label: '消息', icon: 'chat' },
  { name: 'contacts', label: '通讯录', icon: 'users' },
  { name: 'moments', label: '朋友圈', icon: 'compass' },
  { name: 'ai', label: 'AI 助手', icon: 'spark' }
]

const avatarText = computed(() => (auth.displayName || '我').slice(0, 1))

function avatarSrc(url?: string) {
  return url ? new URL(url, window.location.origin).href : ''
}

function isActive(name: string) {
  return route.name === name || (name === 'chats' && route.name === 'chats')
}

function go(name: string) {
  router.push({ name })
}

function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
  document.documentElement.dataset.theme = theme.value
  try {
    localStorage.setItem('hellochat_web_theme', theme.value)
  } catch {
    // ignore
  }
}

onMounted(() => {
  try {
    const saved = localStorage.getItem('hellochat_web_theme')
      || JSON.parse(localStorage.getItem('hellochat_local_v1') || '{}').theme
    theme.value = saved === 'dark' ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme.value
  } catch {
    theme.value = 'light'
  }
  if (!auth.profile) auth.fetchProfile().catch(() => null)
  notifications.refreshUnread().catch(() => null)
  realtime.connect()
  readInviteCode()
  window.addEventListener('hellochat:auth-lost', onAuthLost)
})

function readInviteCode() {
  const value = route.query.join
  inviteCode.value = typeof value === 'string' ? value : ''
}

async function joinedGroup(conversationId: string) {
  inviteCode.value = ''
  await router.replace({ name: 'chats' })
  await chat.loadConversations()
  if (conversationId) await chat.openConversation(conversationId)
}

watch(() => route.query.join, readInviteCode)

async function onAuthLost() {
  realtime.disconnect()
  await auth.logout().catch(() => null)
  await router.replace({ name: 'login' })
}

onBeforeUnmount(() => {
  window.removeEventListener('hellochat:auth-lost', onAuthLost)
  realtime.disconnect()
})
</script>

<template>
  <div class="app vue-app">
    <aside class="rail">
      <div class="rail-top">
        <button class="rail-avatar" title="个人资料" aria-label="个人资料" @click="go('settings')">
          <img v-if="auth.profile?.avatarUrl" :src="avatarSrc(auth.profile.avatarUrl)" alt="">
          <template v-else>{{ avatarText }}</template>
        </button>
        <button class="rail-btn rail-bell" title="通知" aria-label="通知" @click="notificationsOpen = true">
          <AppIcon name="bell" />
          <span v-if="notifications.unread" class="rail-dot count">{{ notifications.unread > 99 ? '99+' : notifications.unread }}</span>
        </button>
      </div>
      <nav class="rail-nav">
        <button v-for="item in navItems" :key="item.name" class="rail-btn"
                :class="{ active: isActive(item.name) }" :title="item.label"
                @click="go(item.name)">
          <AppIcon :name="item.icon" />
          <span class="rail-tip">{{ item.label }}</span>
        </button>
      </nav>
      <div class="rail-bottom">
        <button class="rail-btn" :title="theme === 'dark' ? '切换浅色' : '切换深色'" @click="toggleTheme">
          <AppIcon :name="theme === 'dark' ? 'sun' : 'moon'" />
        </button>
      </div>
    </aside>

    <RouterView />
    <NotificationPanel v-if="notificationsOpen" @close="notificationsOpen = false" />
    <JoinGroupDialog v-if="inviteCode" :code="inviteCode"
                     @close="inviteCode = ''" @joined="joinedGroup" />
  </div>
</template>
