<script setup lang="ts">
import { computed, ref } from 'vue'
import { moveDocument } from '@/features/knowledge/api'
import type { KbDocument, KbFolder } from '@/features/knowledge/types'

const props = defineProps<{ document: KbDocument; folders: KbFolder[] }>()
const emit = defineEmits<{ close: []; moved: [] }>()
const selected = ref(props.document.folderId || '')
const busy = ref(false)
const error = ref('')

const options = computed(() => {
  const list: Array<{ id: string; name: string; depth: number }> = []
  const walk = (folders: KbFolder[]) => {
    for (const folder of folders) {
      list.push({ id: folder.id, name: folder.name, depth: folder.depth })
      walk(folder.children || [])
    }
  }
  walk(props.folders)
  return list
})

async function submit() {
  busy.value = true
  error.value = ''
  try {
    await moveDocument(props.document.kbId, props.document.id, selected.value || undefined)
    emit('moved')
    emit('close')
  } catch (e) {
    error.value = e instanceof Error ? e.message : '移动失败'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="kb-modal-overlay" @click.self="emit('close')">
    <div class="kb-modal">
      <header><h3>移动文档</h3><button @click="emit('close')">×</button></header>
      <p class="kb-modal-hint">{{ document.title }}</p>
      <label class="kb-radio-row">
        <input v-model="selected" type="radio" value=""> 根目录
      </label>
      <label v-for="option in options" :key="option.id" class="kb-radio-row"
             :style="{ paddingLeft: `${10 + option.depth * 14}px` }">
        <input v-model="selected" type="radio" :value="option.id"> {{ option.name }}
      </label>
      <p v-if="error" class="kb-modal-error">{{ error }}</p>
      <div class="kb-modal-actions">
        <button class="btn-soft" @click="emit('close')">取消</button>
        <button class="btn-primary" :disabled="busy" @click="submit">{{ busy ? '移动中…' : '移动' }}</button>
      </div>
    </div>
  </div>
</template>
