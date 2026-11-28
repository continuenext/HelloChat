<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { documentVersions, restoreVersion, uploadVersion } from '@/features/knowledge/api'
import type { KbDocument, KbDocumentVersion } from '@/features/knowledge/types'

const props = defineProps<{ document: KbDocument }>()
const emit = defineEmits<{ close: []; changed: [] }>()
const versions = ref<KbDocumentVersion[]>([])
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const fileInput = ref<HTMLInputElement | null>(null)

async function load() {
  loading.value = true
  try {
    versions.value = (await documentVersions(props.document.kbId, props.document.id))
      .map((item) => ({ ...item, id: String(item.id) }))
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载版本失败'
  } finally {
    loading.value = false
  }
}

async function chooseVersion(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  busy.value = true
  try {
    await uploadVersion(props.document.kbId, props.document.id, file)
    await load()
    emit('changed')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '上传版本失败')
  } finally {
    busy.value = false
  }
}

async function restore(version: KbDocumentVersion) {
  if (!window.confirm(`恢复 v${version.version}？当前版本会保留在历史中。`)) return
  busy.value = true
  try {
    await restoreVersion(props.document.kbId, props.document.id, version.version)
    await load()
    emit('changed')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '恢复失败')
  } finally {
    busy.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="kb-modal-overlay" @click.self="emit('close')">
    <div class="kb-modal">
      <header><h3>版本历史</h3><button @click="emit('close')">×</button></header>
      <p class="kb-modal-hint">{{ document.title }}</p>
      <div v-if="loading" class="vue-empty">加载中…</div>
      <div v-else class="kb-version-list">
        <div v-for="version in versions" :key="version.id" class="kb-version-row">
          <span>
            <strong>v{{ version.version }}</strong>
            <small>{{ version.fileName }} · {{ version.chunkCount }} 切片</small>
          </span>
          <span class="kb-version-actions">
            <button v-if="version.current" class="btn-soft sm" disabled>当前版本</button>
            <button v-else class="btn-soft sm" :disabled="busy" @click="restore(version)">恢复</button>
          </span>
        </div>
      </div>
      <p v-if="error" class="kb-modal-error">{{ error }}</p>
      <div class="kb-modal-actions">
        <button class="btn-soft" @click="emit('close')">关闭</button>
        <button class="btn-primary" :disabled="busy" @click="fileInput?.click()">上传新版本</button>
        <input ref="fileInput" class="hidden" type="file" accept=".pdf,.docx,.txt,.md" @change="chooseVersion">
      </div>
    </div>
  </div>
</template>
