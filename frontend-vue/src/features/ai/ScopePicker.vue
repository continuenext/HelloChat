<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { request } from '@/shared/api/http'
import type { KbFolder, KbTree } from '@/features/knowledge/types'
import type { KbScope } from '@/features/ai/types'

const props = defineProps<{ sessionId: string; current: KbScope | null }>()
const emit = defineEmits<{ close: []; saved: [] }>()
const trees = ref<KbTree[]>([])
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const mode = ref<'default' | 'whole' | 'folder'>('default')
const selectedKb = ref('')
const selectedFolder = ref('')

const currentItem = computed(() => props.current?.items?.[0])
const folders = computed(() => trees.value.find((tree) => tree.kbId === selectedKb.value)?.folders || [])

function normalizeFolder(folder: KbFolder): KbFolder {
  return {
    ...folder,
    id: String(folder.id),
    kbId: String(folder.kbId),
    parentId: folder.parentId ? String(folder.parentId) : undefined,
    children: (folder.children || []).map(normalizeFolder)
  }
}

function flatten(folders: KbFolder[]): Array<{ id: string; name: string; depth: number }> {
  const list: Array<{ id: string; name: string; depth: number }> = []
  const walk = (items: KbFolder[]) => {
    for (const item of items) {
      list.push({ id: item.id, name: item.name, depth: item.depth })
      walk(item.children || [])
    }
  }
  walk(folders)
  return list
}

async function save() {
  busy.value = true
  error.value = ''
  try {
    if (mode.value === 'default') {
      await request(`/ai/chat/scope?sessionId=${encodeURIComponent(props.sessionId)}`, { method: 'DELETE' })
    } else {
      if (!selectedKb.value) throw new Error('请选择知识库')
      if (mode.value === 'folder' && !selectedFolder.value) throw new Error('请选择目录')
      await request('/ai/chat/scope', {
        method: 'PUT',
        body: {
          sessionId: props.sessionId,
          items: [{
            kbId: selectedKb.value,
            folderIds: mode.value === 'folder' ? [selectedFolder.value] : []
          }]
        }
      })
    }
    emit('saved')
    emit('close')
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存范围失败'
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  loading.value = true
  try {
    trees.value = (await request<KbTree[]>('/ai/kb-tree')).map((tree) => ({
      ...tree,
      kbId: String(tree.kbId),
      folders: (tree.folders || []).map(normalizeFolder)
    }))
    if (props.current?.defaultScope) {
      mode.value = 'default'
    } else if (currentItem.value) {
      selectedKb.value = String(currentItem.value.kbId)
      selectedFolder.value = String(currentItem.value.folders?.[0]?.id || '')
      mode.value = selectedFolder.value ? 'folder' : 'whole'
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载知识库失败'
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="kb-modal-overlay" @click.self="emit('close')">
    <div class="kb-modal">
      <header><h3>选择知识库范围</h3><button @click="emit('close')">×</button></header>
      <div v-if="loading" class="vue-empty">加载中…</div>
      <template v-else>
        <label class="kb-radio-row">
          <input v-model="mode" type="radio" value="default"> 默认范围（个人库 + 全局库）
        </label>
        <label class="kb-radio-row">
          <input v-model="mode" type="radio" value="whole"> 整个知识库
        </label>
        <label class="kb-radio-row">
          <input v-model="mode" type="radio" value="folder"> 指定目录
        </label>
        <div v-if="mode !== 'default'" class="ai-scope-fields">
          <select v-model="selectedKb" @change="selectedFolder = ''">
            <option value="">选择知识库</option>
            <option v-for="tree in trees" :key="tree.kbId" :value="tree.kbId">{{ tree.kbName }}</option>
          </select>
          <select v-if="mode === 'folder'" v-model="selectedFolder">
            <option value="">选择目录</option>
            <option v-for="folder in flatten(folders)" :key="folder.id" :value="folder.id">
              {{ '　'.repeat(folder.depth) }}{{ folder.name }}
            </option>
          </select>
        </div>
        <p v-if="error" class="kb-modal-error">{{ error }}</p>
        <div class="kb-modal-actions">
          <button class="btn-soft" @click="emit('close')">取消</button>
          <button class="btn-primary" :disabled="busy" @click="save">{{ busy ? '保存中…' : '保存' }}</button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.ai-scope-fields { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; }
.ai-scope-fields select { padding: 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel-2); color: var(--text); }
</style>
