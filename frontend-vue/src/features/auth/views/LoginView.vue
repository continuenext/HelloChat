<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/features/auth/stores/auth'

const auth = useAuthStore()
const router = useRouter()
const route = useRoute()
const mode = ref<'login' | 'register'>('login')
const account = ref('')
const password = ref('')
const nickname = ref('')
const localError = ref('')

const isRegister = computed(() => mode.value === 'register')
const submitText = computed(() => (isRegister.value ? '注册并进入' : '进入 HelloChat'))
const errorText = computed(() => localError.value || auth.error)

async function submit() {
  localError.value = ''
  if (!account.value.trim() || !password.value) {
    localError.value = '请输入账号和密码'
    return
  }
  try {
    if (isRegister.value) {
      await auth.register(account.value, password.value, nickname.value)
    } else {
      await auth.login(account.value, password.value)
    }
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/chats'
    await router.replace(redirect)
  } catch (e) {
    localError.value = e instanceof Error ? e.message : '操作失败'
  }
}
</script>

<template>
  <div class="login-screen">
    <div class="login-bg">
      <span class="blob b1" /><span class="blob b2" /><span class="blob b3" />
      <span class="grid-lines" />
    </div>
    <div class="login-card">
      <div class="brand">
        <div class="brand-logo">H</div>
        <div>
          <h1>HelloChat</h1>
          <p>智能即时通讯 · Vue 重构版</p>
        </div>
      </div>

      <div class="login-tabs">
        <button type="button" class="tab" :class="{ active: mode === 'login' }" @click="mode = 'login'">登录</button>
        <button type="button" class="tab" :class="{ active: mode === 'register' }" @click="mode = 'register'">注册</button>
      </div>

      <form @submit.prevent="submit">
        <label for="account">账号</label>
        <input id="account" v-model="account" autocomplete="username" placeholder="输入用户名">
        <template v-if="isRegister">
          <label for="nickname">昵称</label>
          <input id="nickname" v-model="nickname" autocomplete="nickname" placeholder="给自己起个昵称">
        </template>
        <label for="password">密码</label>
        <input id="password" v-model="password" type="password"
               :autocomplete="isRegister ? 'new-password' : 'current-password'"
               placeholder="输入密码">
        <p v-if="errorText" class="login-error">{{ errorText }}</p>
        <button class="btn-primary login-submit" type="submit" :disabled="auth.loading">
          {{ auth.loading ? '请稍候…' : submitText }}
        </button>
      </form>

      <p class="login-hint">用户名 3-32 位字母/数字/下划线 · 密码至少 6 位</p>
      <div class="login-foot">
        <span>Vue 3</span><i /><span>TypeScript</span><i /><span>Pinia</span><i /><span>Vite</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.login-error {
  margin: 10px 0 0;
  color: var(--danger);
  font-size: 12px;
}
</style>
