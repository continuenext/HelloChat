<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { request } from '@/shared/api/http'
import { useAuthStore } from '@/features/auth/stores/auth'

interface Status {
  enabled: boolean
  model: string
  ragReady: boolean
  vectorStore?: string
  mcpTools?: string[]
}

interface Quota {
  limit: number
  used: number
  remaining: number
  date: string
}

interface Usage {
  todayTokens: number
  monthTokens: number
  monthCostCny: number
  dailyTokenBudget: number
  monthlyCostBudgetCny: number
}

const emit = defineEmits<{ close: [] }>()
const auth = useAuthStore()
const status = ref<Status | null>(null)
const quota = ref<Quota | null>(null)
const usage = ref<Usage | null>(null)
const loading = ref(true)

onMounted(async () => {
  loading.value = true
  try {
    status.value = await request<Status>('/ai/status')
    quota.value = await request<Quota>('/ai/quota').catch(() => null)
    if (auth.profile?.role === 'ADMIN') {
      usage.value = await request<Usage>('/ai/usage?days=30').catch(() => null)
    }
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="kb-modal-overlay" @click.self="emit('close')">
    <div class="kb-modal">
      <header><h3>AI 设置</h3><button @click="emit('close')">×</button></header>
      <div v-if="loading" class="vue-empty">加载中…</div>
      <div v-else class="ai-settings">
        <div class="setting-line"><span>状态</span><strong>{{ status?.enabled ? '已启用' : '未启用' }}</strong></div>
        <div class="setting-line"><span>模型</span><strong>{{ status?.model || '未知' }}</strong></div>
        <div class="setting-line"><span>知识库 RAG</span><strong>{{ status?.ragReady ? '已就绪' : '未就绪' }}</strong></div>
        <div class="setting-line"><span>向量库</span><strong>{{ status?.vectorStore || '未知' }}</strong></div>
        <div class="setting-line"><span>MCP 工具</span><strong>{{ (status?.mcpTools || []).join('、') || '无' }}</strong></div>
        <div class="setting-line">
          <span>今日额度</span>
          <strong>{{ quota && quota.limit > 0 ? `${quota.used} / ${quota.limit} tokens` : '不限额' }}</strong>
        </div>
        <template v-if="usage">
          <div class="setting-line"><span>今日总用量</span><strong>{{ usage.todayTokens }} tokens</strong></div>
          <div class="setting-line"><span>本月用量</span><strong>{{ usage.monthTokens }} tokens</strong></div>
          <div class="setting-line"><span>本月成本</span><strong>¥{{ Number(usage.monthCostCny || 0).toFixed(2) }}</strong></div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ai-settings { display: flex; flex-direction: column; gap: 2px; margin-top: 8px; }
.setting-line { display: flex; justify-content: space-between; gap: 14px; padding: 9px 2px; border-bottom: 1px solid var(--line); font-size: 12px; }
.setting-line span { color: var(--muted); }
.setting-line strong { font-weight: 600; text-align: right; }
</style>
