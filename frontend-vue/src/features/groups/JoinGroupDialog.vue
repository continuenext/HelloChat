<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { request } from '@/shared/api/http'

interface Preview {
  groupId: string
  conversationId: string
  name: string
  avatarUrl?: string
  ownerName?: string
  memberCount: number
  joinMode: string
  member: boolean
}

const props = defineProps<{ code: string }>()
const emit = defineEmits<{ close: []; joined: [conversationId: string] }>()
const preview = ref<Preview | null>(null)
const loading = ref(true)
const busy = ref(false)
const error = ref('')

async function load() {
  try {
    const data = await request<Preview>(`/groups/invites/${encodeURIComponent(props.code)}`)
    preview.value = {
      ...data,
      groupId: String(data.groupId),
      conversationId: String(data.conversationId)
    }
    if (data.member) emit('joined', String(data.conversationId))
  } catch (e) {
    error.value = e instanceof Error ? e.message : '邀请链接无效'
  } finally {
    loading.value = false
  }
}

async function join() {
  busy.value = true
  try {
    const result = await request<{ result: string; conversationId?: string; message?: string }>(
      `/groups/invites/${encodeURIComponent(props.code)}/join`, { method: 'POST', body: {} }
    )
    if (result.result === 'PENDING') {
      window.alert(result.message || '入群申请已提交，等待管理员审批')
      emit('close')
      return
    }
    emit('joined', String(result.conversationId || preview.value?.conversationId || ''))
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '加入失败')
  } finally {
    busy.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="kb-modal-overlay" @click.self="emit('close')">
    <div class="kb-modal join-dialog">
      <header><h3>群聊邀请</h3><button @click="emit('close')">×</button></header>
      <div v-if="loading" class="vue-empty">加载中…</div>
      <div v-else-if="error" class="vue-empty error">{{ error }}</div>
      <template v-else-if="preview">
        <div class="join-icon">{{ (preview.name || '群').slice(0, 1) }}</div>
        <h2>{{ preview.name }}</h2>
        <p class="join-meta">{{ preview.ownerName || '群主' }} · {{ preview.memberCount }} 位成员</p>
        <p class="join-meta">{{ preview.joinMode === 'APPROVAL' ? '需要管理员审批' : '可直接加入' }}</p>
        <div class="kb-modal-actions">
          <button class="btn-soft" @click="emit('close')">暂不加入</button>
          <button class="btn-primary" :disabled="busy" @click="join">
            {{ busy ? '处理中…' : (preview.joinMode === 'APPROVAL' ? '申请加入' : '加入群聊') }}
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.join-dialog { text-align: center; }
.join-icon { width: 60px; height: 60px; border-radius: 18px; margin: 8px auto; display: grid; place-items: center; color: #fff; font-size: 26px; font-weight: 700; background: linear-gradient(135deg, #7aa2ff, #a78bfa); }
.join-dialog h2 { margin: 8px 0 4px; font-size: 18px; }
.join-meta { margin: 4px 0; color: var(--muted); font-size: 12px; }
.join-dialog .kb-modal-actions { justify-content: center; }
</style>
