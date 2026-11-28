<script setup lang="ts">
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/features/auth/stores/auth'
import AppIcon from '@/shared/ui/AppIcon.vue'

const auth = useAuthStore()
const router = useRouter()

async function logout() {
  await auth.logout()
  await router.replace({ name: 'login' })
}
</script>

<template>
  <section class="vue-page">
    <header class="page-head">
      <div><h1>设置</h1><p>账号与客户端</p></div>
    </header>
    <div class="page-body">
      <div class="profile-card">
        <span class="profile-avatar">{{ (auth.displayName || '我').slice(0, 1) }}</span>
        <div>
          <h2>{{ auth.displayName }}</h2>
          <p>@{{ auth.profile?.username }} · {{ auth.profile?.role || 'USER' }}</p>
        </div>
      </div>
      <div class="setting-list">
        <div class="setting-row"><span>用户 ID</span><code>{{ auth.profile?.id }}</code></div>
        <div class="setting-row"><span>签名</span><span>{{ auth.profile?.signature || '未设置' }}</span></div>
        <div class="setting-row"><span>后端架构</span><span>模块化单体（暂不调整）</span></div>
      </div>
      <button class="btn-soft danger logout-btn" @click="logout"><AppIcon name="logout" />退出登录</button>
    </div>
  </section>
</template>

<style scoped>
.profile-card { display: flex; align-items: center; gap: 14px; padding: 18px; border: 1px solid var(--line); border-radius: 16px; background: var(--panel); margin-bottom: 16px; }
.profile-avatar { width: 58px; height: 58px; border-radius: 18px; display: grid; place-items: center; color: #fff; font-size: 24px; font-weight: 700; background: linear-gradient(135deg, #7aa2ff, #a78bfa); }
.profile-card h2 { margin: 0 0 4px; font-size: 18px; }
.profile-card p { margin: 0; color: var(--muted); font-size: 12px; }
.setting-list { border: 1px solid var(--line); border-radius: 14px; background: var(--panel); padding: 4px 14px; }
.setting-row { display: flex; justify-content: space-between; gap: 20px; padding: 12px 0; border-bottom: 1px solid var(--line); font-size: 13px; }
.setting-row:last-child { border-bottom: 0; }
.setting-row span:last-child { color: var(--muted); }
.logout-btn { margin-top: 18px; display: inline-flex; align-items: center; gap: 6px; }
</style>
