<script setup lang="ts">
import { computed } from 'vue'
import type { AiMessage } from '@/features/ai/types'
import MarkdownContent from './MarkdownContent.vue'
import CitationList from './CitationList.vue'

const props = defineProps<{
  message: AiMessage
  isLastAssistant: boolean
  regenerating: boolean
}>()
const emit = defineEmits<{
  feedback: [message: AiMessage, value: string]
  regenerate: [message: AiMessage]
}>()

const isUser = computed(() => props.message.role === 'user')
const persisted = computed(() => props.message.id && !String(props.message.id).startsWith('tmp_'))
const time = computed(() => {
  if (props.message.streaming) return ''
  const value = isUser.value ? props.message.createdAt : (props.message.completedAt || props.message.createdAt)
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameDay = date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
  const hm = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  return sameDay ? hm : `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${hm}`
})
</script>

<template>
  <div class="ai-msg" :class="isUser ? 'user' : 'assistant'">
    <div class="ai-role">
      <span>{{ isUser ? '我' : 'AI' }}</span>
      <span v-if="time" class="ai-msg-time">{{ time }}</span>
    </div>
    <div v-if="message.thinking" class="ai-bubble ai-thinking">
      正在思考<span class="typing"><span /><span /><span /></span>
    </div>
    <div v-else class="ai-bubble">
      <template v-if="isUser">{{ message.content }}</template>
      <MarkdownContent v-else :content="message.content" />
      <div v-if="message.modelAvailable === false" class="ai-fallback-tag">模型暂不可用，已返回降级提示</div>
      <div v-if="message.stopped" class="ai-fallback-tag">已停止生成</div>
      <CitationList :citations="message.citations" />
    </div>
    <div v-if="!isUser && !message.thinking && !message.streaming" class="ai-msg-actions">
      <template v-if="persisted">
        <button type="button" class="ai-action" :class="{ active: message.feedback === 'LIKE' }"
                title="回答有帮助" @click="emit('feedback', message, 'LIKE')">👍</button>
        <button type="button" class="ai-action" :class="{ active: message.feedback === 'DISLIKE' }"
                title="回答没帮助" @click="emit('feedback', message, 'DISLIKE')">👎</button>
      </template>
      <button v-if="isLastAssistant" type="button" class="ai-action ai-action-text"
              :disabled="regenerating" @click="emit('regenerate', message)">
        {{ regenerating ? '生成中…' : '重新生成' }}
      </button>
    </div>
  </div>
</template>
