import { createRouter, createWebHistory } from 'vue-router'
import { hasSession, isAuthError } from '@/shared/api/http'
import { useAuthStore } from '@/features/auth/stores/auth'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('@/features/auth/views/LoginView.vue')
    },
    {
      path: '/',
      component: () => import('@/app/layouts/MainLayout.vue'),
      meta: { requiresAuth: true },
      children: [
        { path: '', redirect: '/chats' },
        { path: 'chats', name: 'chats', component: () => import('@/features/chat/views/ChatsView.vue') },
        { path: 'contacts', name: 'contacts', component: () => import('@/features/contacts/views/ContactsView.vue') },
        { path: 'moments', name: 'moments', component: () => import('@/features/moments/views/MomentsView.vue') },
        { path: 'ai', name: 'ai', component: () => import('@/features/ai/views/AiView.vue') },
        { path: 'knowledge', name: 'knowledge', component: () => import('@/features/knowledge/views/KnowledgeView.vue') },
        { path: 'settings', name: 'settings', component: () => import('@/features/settings/views/SettingsView.vue') }
      ]
    },
    { path: '/:pathMatch(.*)*', redirect: '/chats' }
  ]
})

router.beforeEach(async (to) => {
  const authed = hasSession()
  if (to.meta.requiresAuth && !authed) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  if (to.name === 'login' && authed) {
    return { name: 'chats' }
  }
  if (authed) {
    const auth = useAuthStore()
    if (!auth.profile) {
      try {
        await auth.fetchProfile()
      } catch (error) {
        if (isAuthError(error)) {
          auth.authenticated = false
          return { name: 'login', query: { redirect: to.fullPath } }
        }
        // 网络异常不阻断路由；页面可重试
      }
    }
  }
})

export default router
