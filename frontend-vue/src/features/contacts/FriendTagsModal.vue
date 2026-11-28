<script setup lang="ts">
import { ref } from 'vue'
import { useContactsStore } from '@/features/contacts/stores/contacts'
import type { Friend } from '@/features/contacts/types'

const props = defineProps<{ friend: Friend }>()
const emit = defineEmits<{ close: [] }>()
const contacts = useContactsStore()
const selected = ref<Set<string>>(new Set((props.friend.tags || []).map((tag) => tag.id)))
const busy = ref(false)

function toggle(id: string) {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}

async function save() {
  busy.value = true
  try {
    await contacts.setTags(props.friend, Array.from(selected.value))
    emit('close')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '保存失败')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="kb-modal-overlay" @click.self="emit('close')">
    <div class="kb-modal">
      <header><h3>好友标签 · {{ friend.remark || friend.nickname || friend.username }}</h3><button @click="emit('close')">×</button></header>
      <div v-if="!contacts.tags.length" class="vue-empty">还没有标签，请在标签管理中创建</div>
      <label v-for="tag in contacts.tags" :key="tag.id" class="kb-radio-row">
        <input type="checkbox" :checked="selected.has(tag.id)" @change="toggle(tag.id)">
        {{ tag.name }}
      </label>
      <div class="kb-modal-actions">
        <button class="btn-soft" @click="emit('close')">取消</button>
        <button class="btn-primary" :disabled="busy" @click="save">保存</button>
      </div>
    </div>
  </div>
</template>
