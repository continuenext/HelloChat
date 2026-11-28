<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/features/auth/stores/auth'
import { request } from '@/shared/api/http'
import AppIcon from '@/shared/ui/AppIcon.vue'
import FavoritesPanel from '@/features/settings/FavoritesPanel.vue'

interface Wallet {
  balanceCents: number
  updatedAt?: string
}

interface Profile {
  id: string
  username: string
  nickname?: string
  avatarUrl?: string
  signature?: string
  role?: string
  presenceMode?: string
}

const auth = useAuthStore()
const router = useRouter()
const nickname = ref('')
const signature = ref('')
const presence = ref('ONLINE')
const wallet = ref<Wallet | null>(null)
const saving = ref(false)
const message = ref('')
const favoritesOpen = ref(false)
const avatarInput = ref<HTMLInputElement | null>(null)
const uploadingAvatar = ref(false)
const avatarUrl = ref('')

async function load() {
  if (!auth.profile) await auth.fetchProfile().catch(() => null)
  nickname.value = auth.profile?.nickname || ''
  signature.value = auth.profile?.signature || ''
  presence.value = auth.profile?.presenceMode || 'ONLINE'
  avatarUrl.value = auth.profile?.avatarUrl || ''
  wallet.value = await request<Wallet>('/wallet').catch(() => null)
}

async function saveProfile() {
  saving.value = true
  message.value = ''
  try {
    const updated = await request<Profile>('/users/me', {
      method: 'PATCH',
      body: { nickname: nickname.value.trim(), signature: signature.value.trim() }
    })
    auth.profile = updated
    message.value = '资料已保存'
  } catch (e) {
    message.value = e instanceof Error ? e.message : '保存失败'
  } finally {
    saving.value = false
  }
}

async function chooseAvatar(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  uploadingAvatar.value = true
  try {
    const form = new FormData()
    form.append('file', file)
    form.append('purpose', 'AVATAR')
    const uploaded = await request<{ url: string }>('/files/upload', { method: 'POST', body: form })
    const updated = await request<Profile>('/users/me', {
      method: 'PATCH', body: { avatarUrl: uploaded.url }
    })
    auth.profile = updated
    avatarUrl.value = updated.avatarUrl || ''
    message.value = '头像已更新'
  } catch (e) {
    message.value = e instanceof Error ? e.message : '头像上传失败'
  } finally {
    uploadingAvatar.value = false
  }
}

async function savePresence() {
  try {
    const updated = await request<Profile>('/users/me/presence', {
      method: 'PATCH', body: { mode: presence.value }
    })
    auth.profile = updated
    message.value = '在线状态已更新'
  } catch (e) {
    message.value = e instanceof Error ? e.message : '更新失败'
  }
}

async function recharge() {
  const amount = window.prompt('演示充值金额（元）', '10')
  if (!amount) return
  const cents = Math.round(Number(amount) * 100)
  if (!(cents >= 1)) {
    window.alert('金额不合法')
    return
  }
  try {
    wallet.value = await request<Wallet>('/wallet/recharge', {
      method: 'POST',
      body: {
        amountCents: cents,
        clientRequestId: `web_recharge_${Date.now().toString(36)}`
      }
    })
    message.value = '充值成功'
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '充值失败')
  }
}

function avatarSrc(url?: string) {
  if (!url) return ''
  return new URL(url, window.location.origin).href
}

function yuan(cents?: number) {
  return `¥${((cents || 0) / 100).toFixed(2)}`
}

async function logout() {
  await auth.logout()
  await router.replace({ name: 'login' })
}

onMounted(load)
</script>

<template>
  <section class="vue-page">
    <header class="page-head">
      <div><h1>设置</h1><p>账号资料、钱包与客户端</p></div>
    </header>
    <div class="page-body settings-body">
      <div class="profile-card">
        <button class="profile-avatar" title="更换头像" :disabled="uploadingAvatar" @click="avatarInput?.click()">
          <img v-if="avatarUrl" :src="avatarSrc(avatarUrl)" alt="">
          <template v-else>{{ (auth.displayName || '我').slice(0, 1) }}</template>
        </button>
        <input ref="avatarInput" class="hidden" type="file" accept="image/jpeg,image/png,image/webp"
               @change="chooseAvatar">
        <div>
          <h2>{{ auth.displayName }}</h2>
          <p>@{{ auth.profile?.username }} · {{ auth.profile?.role || 'USER' }}</p>
        </div>
        <span class="wallet-chip">钱包 {{ yuan(wallet?.balanceCents) }}</span>
      </div>

      <section class="setting-card">
        <h3>个人资料</h3>
        <label>昵称<input v-model="nickname" maxlength="32"></label>
        <label>签名<textarea v-model="signature" rows="2" maxlength="255" /></label>
        <button class="btn-primary sm" :disabled="saving" @click="saveProfile">{{ saving ? '保存中…' : '保存资料' }}</button>
      </section>

      <section class="setting-card">
        <h3>在线状态</h3>
        <div class="inline-row">
          <select v-model="presence" @change="savePresence">
            <option value="ONLINE">在线</option>
            <option value="BUSY">忙碌</option>
          </select>
          <span class="setting-hint">状态会同步给好友</span>
        </div>
      </section>

      <section class="setting-card">
        <h3>钱包</h3>
        <div class="inline-row">
          <strong class="balance">{{ yuan(wallet?.balanceCents) }}</strong>
          <button class="btn-soft sm" @click="recharge">演示充值</button>
        </div>
        <p class="setting-hint">演示充值仅在开发环境开放；生产应接真实支付。</p>
      </section>

      <section class="setting-card">
        <h3>账号</h3>
        <div class="inline-row">
          <span class="setting-hint">用户 ID：{{ auth.profile?.id }}</span>
          <div class="inline-actions">
            <button class="btn-soft sm" @click="favoritesOpen = true">我的收藏</button>
            <button class="btn-soft sm danger" @click="logout"><AppIcon name="logout" />退出登录</button>
          </div>
        </div>
      </section>

      <p v-if="message" class="setting-message">{{ message }}</p>
      <FavoritesPanel v-if="favoritesOpen" @close="favoritesOpen = false" />
    </div>
  </section>
</template>

<style scoped>
.settings-body { max-width: 720px; }
.profile-card { display: flex; align-items: center; gap: 14px; padding: 18px; border: 1px solid var(--line); border-radius: 16px; background: var(--panel); margin-bottom: 14px; }
.profile-avatar { width: 58px; height: 58px; border-radius: 18px; display: grid; place-items: center; color: #fff; font-size: 24px; font-weight: 700; background: linear-gradient(135deg, #7aa2ff, #a78bfa); border: 0; padding: 0; overflow: hidden; cursor: pointer; }
.profile-avatar img { width: 100%; height: 100%; object-fit: cover; }
.inline-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.profile-card h2 { margin: 0 0 4px; font-size: 18px; }
.profile-card p { margin: 0; color: var(--muted); font-size: 12px; }
.wallet-chip { margin-left: auto; font-size: 12px; color: var(--primary); background: rgba(79,124,255,.1); padding: 5px 9px; border-radius: 999px; }
.setting-card { border: 1px solid var(--line); border-radius: 14px; background: var(--panel); padding: 16px; margin-bottom: 12px; }
.setting-card h3 { margin: 0 0 10px; font-size: 14px; }
.setting-card label { display: flex; flex-direction: column; gap: 5px; font-size: 11px; color: var(--muted); margin-bottom: 10px; }
.setting-card input, .setting-card textarea, .setting-card select { padding: 9px 10px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel-2); color: var(--text); font-size: 13px; }
.inline-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.setting-hint { color: var(--muted); font-size: 11px; }
.balance { font-size: 22px; color: var(--primary); }
.setting-message { color: var(--green); font-size: 12px; }
.setting-card .btn-soft { display: inline-flex; align-items: center; gap: 5px; }
</style>
