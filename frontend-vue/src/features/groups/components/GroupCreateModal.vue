<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { createGroup, searchFriends } from '@/features/groups/api'

interface Friend {
  userId: string
  username: string
  nickname?: string
  remark?: string
}

const emit = defineEmits<{ close: []; created: [conversationId: string] }>()
const name = ref('')
const friends = ref<Friend[]>([])
const selected = ref<Set<string>>(new Set())
const loading = ref(false)
const error = ref('')

const selectedCount = computed(() => selected.value.size)

function displayName(friend: Friend) {
  return friend.remark || friend.nickname || friend.username
}

function toggle(id: string) {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}

async function submit() {
  if (!name.value.trim()) {
    error.value = '请输入群名称'
    return
  }
  if (!selected.value.size) {
    error.value = '至少选择一位成员'
    return
  }
  loading.value = true
  error.value = ''
  try {
    const group = await createGroup(name.value.trim(), Array.from(selected.value))
    emit('created', String(group.conversationId))
  } catch (e) {
    error.value = e instanceof Error ? e.message : '创建群聊失败'
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  try {
    friends.value = await searchFriends()
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载好友失败'
  }
})
</script>

<template>
  <div class="group-overlay" @click.self="emit('close')">
    <div class="group-modal">
      <header><h3>发起群聊</h3><button class="group-close" @click="emit('close')">×</button></header>
      <label>群名称<input v-model="name" maxlength="64" placeholder="给群起个名字"></label>
      <p class="group-hint">选择成员（{{ selectedCount }}）</p>
      <div class="group-friends">
        <button v-for="friend in friends" :key="friend.userId" class="group-friend"
                :class="{ selected: selected.has(friend.userId) }" @click="toggle(friend.userId)">
          <span class="group-avatar">{{ displayName(friend).slice(0, 1) }}</span>
          <span>{{ displayName(friend) }}</span>
          <span class="group-check">{{ selected.has(friend.userId) ? '✓' : '' }}</span>
        </button>
        <div v-if="!friends.length" class="group-hint">还没有好友，先去添加好友</div>
      </div>
      <p v-if="error" class="group-error">{{ error }}</p>
      <div class="group-actions">
        <button class="btn-soft" @click="emit('close')">取消</button>
        <button class="btn-primary" :disabled="loading" @click="submit">{{ loading ? '创建中…' : '创建群聊' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.group-overlay { position: fixed; inset: 0; z-index: 110; background: rgba(8,12,20,.5); display: grid; place-items: center; padding: 20px; }
.group-modal { width: min(420px, 94vw); max-height: 86vh; overflow-y: auto; background: var(--panel); border: 1px solid var(--line); border-radius: 18px; padding: 20px; box-shadow: var(--shadow-lg); }
.group-modal header { display: flex; align-items: center; justify-content: space-between; }
.group-modal h3 { margin: 0; }
.group-close { border: 0; background: transparent; color: var(--muted); font-size: 22px; cursor: pointer; }
.group-modal label { display: flex; flex-direction: column; gap: 5px; margin-top: 14px; font-size: 11px; color: var(--muted); }
.group-modal input { padding: 10px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel-2); color: var(--text); }
.group-hint { color: var(--muted); font-size: 12px; }
.group-friends { display: flex; flex-direction: column; gap: 4px; max-height: 300px; overflow-y: auto; margin-top: 8px; }
.group-friend { display: flex; align-items: center; gap: 9px; padding: 8px; border: 0; border-radius: 9px; background: transparent; color: var(--text); cursor: pointer; text-align: left; }
.group-friend:hover { background: var(--panel-2); }
.group-friend.selected { background: rgba(79, 124, 255, .1); }
.group-avatar { width: 32px; height: 32px; border-radius: 10px; display: grid; place-items: center; background: linear-gradient(135deg, #7aa2ff, #a78bfa); color: #fff; }
.group-check { margin-left: auto; color: var(--primary); font-weight: 700; }
.group-error { color: var(--danger); font-size: 12px; }
.group-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
</style>
