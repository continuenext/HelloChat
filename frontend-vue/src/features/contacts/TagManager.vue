<script setup lang="ts">
import { ref } from 'vue'
import { useContactsStore } from '@/features/contacts/stores/contacts'

const emit = defineEmits<{ close: [] }>()
const contacts = useContactsStore()
const name = ref('')

async function create() {
  if (!name.value.trim()) return
  try {
    await contacts.createTag(name.value.trim())
    name.value = ''
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '创建标签失败')
  }
}

async function remove(id: string, tagName: string) {
  if (!window.confirm(`删除标签「${tagName}」？`)) return
  const tag = contacts.tags.find((item) => item.id === id)
  if (!tag) return
  try {
    await contacts.deleteTag(tag)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}
</script>

<template>
  <div class="kb-modal-overlay" @click.self="emit('close')">
    <div class="kb-modal">
      <header><h3>好友标签</h3><button @click="emit('close')">×</button></header>
      <div class="kb-acl-form">
        <input v-model="name" maxlength="32" placeholder="新标签名称" @keyup.enter="create">
        <button class="btn-primary sm" @click="create">添加</button>
      </div>
      <div v-for="tag in contacts.tags" :key="tag.id" class="kb-version-row">
        <span><strong>{{ tag.name }}</strong></span>
        <button class="btn-soft sm danger" @click="remove(tag.id, tag.name)">删除</button>
      </div>
      <div v-if="!contacts.tags.length" class="vue-empty">还没有标签</div>
    </div>
  </div>
</template>
