import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  clearSession,
  hasSession,
  loginRequest,
  logoutRequest,
  registerRequest,
  request
} from '@/shared/api/http'

export interface UserProfile {
  id: string | number
  username: string
  nickname?: string
  avatarUrl?: string
  signature?: string
  role?: string
  presenceMode?: string
}

export const useAuthStore = defineStore('auth', () => {
  const authenticated = ref(hasSession())
  const profile = ref<UserProfile | null>(null)
  const loading = ref(false)
  const error = ref('')

  const displayName = computed(() =>
    profile.value?.nickname || profile.value?.username || '我'
  )

  async function fetchProfile() {
    if (!hasSession()) {
      profile.value = null
      authenticated.value = false
      return null
    }
    profile.value = await request<UserProfile>('/users/me')
    authenticated.value = true
    return profile.value
  }

  async function login(account: string, password: string) {
    loading.value = true
    error.value = ''
    try {
      await loginRequest(account.trim(), password)
      authenticated.value = true
      await fetchProfile()
    } catch (e) {
      error.value = e instanceof Error ? e.message : '登录失败'
      throw e
    } finally {
      loading.value = false
    }
  }

  async function register(username: string, password: string, nickname: string) {
    loading.value = true
    error.value = ''
    try {
      await registerRequest(username.trim(), password, nickname.trim())
      authenticated.value = true
      await fetchProfile()
    } catch (e) {
      error.value = e instanceof Error ? e.message : '注册失败'
      throw e
    } finally {
      loading.value = false
    }
  }

  async function logout() {
    await logoutRequest()
    clearSession()
    authenticated.value = false
    profile.value = null
  }

  function syncFromStorage() {
    authenticated.value = hasSession()
    if (!authenticated.value) profile.value = null
    return authenticated.value
  }

  return {
    authenticated,
    profile,
    loading,
    error,
    displayName,
    fetchProfile,
    login,
    register,
    logout,
    syncFromStorage
  }
})
