<script setup lang="ts">
import type { KbFolder } from '@/features/knowledge/types'

defineOptions({ name: 'KbFolderNode' })
defineProps<{ node: KbFolder; selectedId: string }>()
const emit = defineEmits<{ select: [folder: KbFolder] }>()
</script>

<template>
  <div>
    <button class="kb-folder-row" :class="{ active: selectedId === node.id }"
            :style="{ paddingLeft: `${10 + node.depth * 14}px` }"
            @click="emit('select', node)">
      <span class="kb-folder-name">{{ node.name }}</span>
      <span class="kb-folder-count">{{ node.documentCount }}</span>
    </button>
    <KbFolderNode v-for="child in node.children" :key="child.id" :node="child"
                  :selected-id="selectedId" @select="emit('select', $event)" />
  </div>
</template>
