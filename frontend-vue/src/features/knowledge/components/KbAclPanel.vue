<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { grantAcl, kbAcl, revokeAcl } from '@/features/knowledge/api'
import type { KbAclEntry } from '@/features/knowledge/types'

const props = defineProps<{ kbId: string }>()
const emit = defineEmits<{ close: [] }>()
const entries = ref<KbAclEntry[]>([])
const username = ref('')
const permission = ref('READ')
const loading = ref(false)
const error = ref('')

async function load() {
  loading.value = true
  try {
    entries.value = (await kbAcl(props.kbId)).map((item) => ({
      ...item,
      userId: String(item.userId)
    }))
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载权限失败'
  } finally {
    loading.value = false
  }
}

async function add() {
  if (!username.value.trim()) return
  try {
    await grantAcl(props.kbId, username.value.trim(), permission.value)
    username.value = ''
    await load()
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '添加权限失败')
  }
}

async function revoke(entry: KbAclEntry) {
  if (!window.confirm(`移除 ${entry.nickname || entry.username} 的权限？`)) return
  try {
    await revokeAcl(props.kbId, entry.userId)
    entries.value = entries.value.filter((item) => item.userId !== entry.userId)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '移除失败')
  }
}

onMounted(load)
</script>

<template>
  <div class="kb-modal-overlay" @click.self="emit('close')">
    <div class="kb-modal">
      <header><h3>知识库权限</h3><button @click="emit('close')">×</button></header>
      <p class="kb-modal-hint">只对知识库所有者/管理员开放</p>
      <div class="kb-acl-form">
        <input v-model="username" placeholder="用户名">
        <select v-model="permission">
          <option value="READ">只读</option>
          <option value="WRITE">可写</option>
          <option value="MANAGE">管理</option>
        </select>
        <button class="btn-primary sm" @click="add">添加</button>
      </div>
      <div v-if="loading" class="vue-empty">加载中…</div>
      <div v-else class="kb-version-list">
        <div v-for="entry in entries" :key="entry.userId" class="kb-version-row">
          <span><strong>{{ entry.nickname || entry.username }}</strong><small>@{{ entry.username }} · {{ entry.permission }}</small></span>
          <button class="btn-soft sm danger" @click="revoke(entry)">移除</button>
        </div>
        <div v-if="!entries.length" class="vue-empty">暂无额外授权</div>
      </div>
      <p v-if="error" class="kb-modal-error">{{ error }}</p>
    </div>
  </div>
</template>
