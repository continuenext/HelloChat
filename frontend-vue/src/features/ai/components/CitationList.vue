<script setup lang="ts">
import { ref } from 'vue'
import type { AiCitation } from '@/features/ai/types'

defineProps<{ citations: AiCitation[] }>()
const openIndex = ref(-1)

function location(citation: AiCitation) {
  const parts: string[] = []
  if (citation.pageNo != null) parts.push(`第 ${citation.pageNo} 页`)
  if (citation.sectionTitle) parts.push(citation.sectionTitle)
  return parts.join(' · ')
}

function title(citation: AiCitation) {
  return (citation.folderPath ? `${citation.folderPath} / ` : '') + (citation.title || '知识库')
}
</script>

<template>
  <div v-if="citations.length" class="ai-citations">
    <div class="ai-citations-title">参考资料</div>
    <div v-for="(citation, index) in citations" :key="citation.chunkId || index"
         class="ai-citation" :class="{ open: openIndex === index }"
         role="button" tabindex="0" @click="openIndex = openIndex === index ? -1 : index"
         @keydown.enter="openIndex = openIndex === index ? -1 : index">
      <span class="ai-citation-index">{{ index + 1 }}</span>
      <span class="ai-citation-body">
        <span class="ai-citation-title" :title="title(citation)">
          {{ title(citation) }}<template v-if="location(citation)"> · {{ location(citation) }}</template>
        </span>
        <span v-if="citation.snippet" class="ai-citation-snippet">{{ citation.snippet }}</span>
      </span>
    </div>
  </div>
</template>
