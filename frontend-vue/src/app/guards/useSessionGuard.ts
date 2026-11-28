import { onBeforeUnmount, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { AUTH_STORAGE_KEY, isAuthError } from '@/shared/api/http'
import { useAuthStore } from '@/features/auth/stores/auth'

const IDLE_TIMEOUT = 30 * 60 * 1000
const ACTIVITY_EVENTS: Array<keyof WindowEventMap> = ['mousemove', 'keydown', 'click', 'touchstart', 'scroll']

export function useSessionGuard() {
  const auth = useAuthStore()
  const router = useRouter()
  let idleTimer: number | null = null
  let loggingOut = false

  const expire = async () => {
    if (loggingOut || !auth.authenticated) return
    loggingOut = true
    try {
      await auth.logout()
    } finally {
      loggingOut = false
      await router.replace({ name: 'login', query: { redirect: router.currentRoute.value.fullPath } })
    }
  }

  const reset = () => {
    if (idleTimer) window.clearTimeout(idleTimer)
    idleTimer = window.setTimeout(expire, IDLE_TIMEOUT)
  }

  const onVisibility = async () => {
    if (document.visibilityState !== 'visible' || !auth.authenticated) return
    try {
      await auth.fetchProfile()
    } catch (e) {
      if (isAuthError(e)) await expire()
    }
  }

  const onStorage = async (event: StorageEvent) => {
    if (event.key !== AUTH_STORAGE_KEY) return
    const hadSession = auth.authenticated
    const now = auth.syncFromStorage()
    if (hadSession && !now) {
      await router.replace({ name: 'login' })
    } else if (!hadSession && now) {
      await auth.fetchProfile().catch(() => null)
      await router.replace({ name: 'chats' })
    }
  }

  onMounted(() => {
    ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, reset, { passive: true }))
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('storage', onStorage)
    reset()
  })

  onBeforeUnmount(() => {
    ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, reset))
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('storage', onStorage)
    if (idleTimer) window.clearTimeout(idleTimer)
  })
}
