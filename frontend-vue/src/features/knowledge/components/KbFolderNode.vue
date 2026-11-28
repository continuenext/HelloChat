<script setup lang="ts">
import type { KbFolder } from '@/features/knowledge/types'

defineOptions({ name: 'KbFolderNode' })
defineProps<{ node: KbFolder; selectedId: string }>()
const emit = defineEmits<{ select: [folder: KbFolder]; rename: [folder: KbFolder]; delete: [folder: KbFolder] }>()
</script>

<template>
  <div>
    <div class="kb-folder-line" :class="{ active: selectedId === node.id }"
         :style="{ paddingLeft: `${10 + node.depth * 14}px` }">
      <button class="kb-folder-row" @click="emit('select', node)">
        <span class="kb-folder-name">{{ node.name }}</span>
        <span class="kb-folder-count">{{ node.documentCount }}</span>
      </button>
      <span class="kb-folder-actions">
        <button title="重命名" @click.stop="emit('rename', node)">✎</button>
        <button title="删除" @click.stop="emit('delete', node)">×</button>
      </span>
    </div>
    <KbFolderNode v-for="child in node.children" :key="child.id" :node="child"
                  :selected-id="selectedId" @select="emit('select', $event)"
                  @rename="emit('rename', $event)" @delete="emit('delete', $event)" />
  </div>
</template>

<style scoped>
.kb-folder-line { display: flex; align-items: center; border-radius: 8px; }
.kb-folder-line:hover, .kb-folder-line.active { background: var(--panel-2); }
.kb-folder-line.active .kb-folder-row { color: var(--primary); }
.kb-folder-line .kb-folder-row { flex: 1; padding: 7px 4px; background: transparent; }
.kb-folder-line .kb-folder-row:hover { background: transparent; }
.kb-folder-actions { display: none; gap: 2px; padding-right: 4px; }
.kb-folder-line:hover .kb-folder-actions { display: flex; }
.kb-folder-actions button { border: 0; background: transparent; color: var(--muted); cursor: pointer; border-radius: 4px; width: 18px; height: 18px; }
.kb-folder-actions button:hover { background: var(--panel-3); color: var(--text); }
</style>
