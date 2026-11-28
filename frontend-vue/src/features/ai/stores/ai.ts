import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import * as aiApi from '@/features/ai/api'
import type { AiConversation, AiMessage, KbScope } from '@/features/ai/types'

function clientRequestId() {
  return `web_ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function normalizeMessage(message: AiMessage): AiMessage {
  return {
    ...message,
    id: String(message.id),
    citations: message.citations || [],
    feedback: message.feedback ?? null,
    completedAt: message.role === 'assistant' ? message.createdAt : undefined
  }
}

export const useAiStore = defineStore('ai', () => {
  const conversations = ref<AiConversation[]>([])
  const activeId = ref('')
  const messages = ref<AiMessage[]>([])
  const scope = ref<KbScope | null>(null)
  const loading = ref(false)
  const messagesLoading = ref(false)
  const streaming = ref(false)
  const regenerating = ref(false)
  const hasEarlier = ref(false)
  const error = ref('')
  let controller: (AbortController & { stopped?: boolean }) | null = null

  const activeConversation = computed(() =>
    conversations.value.find((item) => String(item.id) === String(activeId.value)) || null
  )
  const activeTitle = computed(() => activeConversation.value?.title || 'AI 助手')
  const scopeLabel = computed(() => {
    const value = scope.value
    if (!value) return '默认范围'
    if (value.defaultScope) return '默认范围 · 个人库 + 全局库'
    if (!value.items.length) return '未选择知识库'
    return value.items.map((item) => {
      const folders = item.folders?.map((folder) => folder.name).filter(Boolean)
      return item.kbName + (folders && folders.length ? ` / ${folders.join('、')}` : '')
    }).join('；')
  })

  async function loadConversations() {
    loading.value = true
    error.value = ''
    try {
      conversations.value = await aiApi.listConversations()
      if (activeId.value && !conversations.value.some((item) => String(item.id) === activeId.value)) {
        activeId.value = ''
        messages.value = []
        scope.value = null
      }
      if (!activeId.value && conversations.value.length) {
        await openConversation(String(conversations.value[0].id))
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : '加载 AI 会话失败'
    } finally {
      loading.value = false
    }
  }

  async function refreshConversations() {
    try {
      conversations.value = await aiApi.listConversations()
    } catch {
      // 列表刷新失败不影响当前回答
    }
  }

  async function openConversation(id: string) {
    activeId.value = String(id)
    messagesLoading.value = true
    try {
      const [items, currentScope] = await Promise.all([
        aiApi.conversationMessages(id),
        aiApi.getScope(id).catch(() => null)
      ])
      hasEarlier.value = items.length > 50
      messages.value = (items.length > 50 ? items.slice(items.length - 50) : items)
        .map(normalizeMessage)
      scope.value = currentScope
    } catch (e) {
      messages.value = []
      error.value = e instanceof Error ? e.message : '加载 AI 消息失败'
    } finally {
      messagesLoading.value = false
    }
  }

  async function loadEarlier() {
    if (!activeId.value || messagesLoading.value || !messages.value.length) return
    messagesLoading.value = true
    try {
      const items = await aiApi.conversationMessages(activeId.value, 51, messages.value[0].id)
      const seen = new Set(messages.value.map((item) => String(item.id)))
      const older = items
        .filter((item) => !seen.has(String(item.id)))
        .map(normalizeMessage)
      messages.value = older.concat(messages.value)
      hasEarlier.value = items.length > 50
    } finally {
      messagesLoading.value = false
    }
  }

  async function createConversation() {
    const created = await aiApi.createConversation()
    const normalized = { ...created, id: String(created.id) }
    conversations.value = [normalized, ...conversations.value]
    activeId.value = normalized.id
    messages.value = []
    scope.value = null
    await loadScope()
    return normalized
  }

  async function ensureConversation() {
    if (activeId.value) return activeId.value
    const created = await createConversation()
    return created.id
  }

  async function loadScope() {
    if (!activeId.value) {
      scope.value = null
      return null
    }
    scope.value = await aiApi.getScope(activeId.value).catch(() => null)
    return scope.value
  }

  async function send(text: string) {
    const content = text.trim()
    if (!content || streaming.value || regenerating.value) return
    streaming.value = true
    error.value = ''
    let conversationId = ''
    try {
      conversationId = await ensureConversation()
    } catch (e) {
      streaming.value = false
      error.value = e instanceof Error ? e.message : '创建会话失败'
      return
    }
    const user: AiMessage = {
      id: `tmp_u_${Date.now()}`,
      role: 'user',
      content,
      citations: [],
      modelAvailable: true,
      createdAt: new Date().toISOString()
    }
    const assistant: AiMessage = {
      id: `tmp_a_${Date.now()}`,
      role: 'assistant',
      content: '',
      citations: [],
      modelAvailable: true,
      thinking: true,
      streaming: true
    }
    messages.value = messages.value.concat(user, assistant)
    const assistantRef = messages.value[messages.value.length - 1]
    const currentController = new AbortController() as AbortController & { stopped?: boolean }
    controller = currentController
    let completed = false
    let aborted = false
    let streamError = ''
    try {
      await aiApi.streamChat(conversationId, clientRequestId(), content, (event, data) => {
        if (event === 'meta') {
          const payload = data as { citations?: AiMessage['citations'] }
          assistantRef.citations = payload?.citations || []
        } else if (event === 'delta') {
          const payload = data as { content?: string }
          assistantRef.thinking = false
          assistantRef.content += payload?.content || ''
        } else if (event === 'done') {
          completed = true
          assistantRef.completedAt = new Date().toISOString()
          const payload = data as { messageId?: string | number }
          if (payload?.messageId) assistantRef.id = String(payload.messageId)
        } else if (event === 'error') {
          const payload = data as { message?: string }
          streamError = payload?.message || 'AI 生成失败'
        }
      }, currentController.signal)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') aborted = true
      else streamError = e instanceof Error ? e.message : 'AI 生成失败'
    } finally {
      controller = null
      assistantRef.thinking = false
      assistantRef.streaming = false
      if (!assistantRef.completedAt) assistantRef.completedAt = new Date().toISOString()
      const stopped = (currentController.stopped || aborted) && !completed
      if (stopped) {
        assistantRef.stopped = Boolean(assistantRef.content)
        if (!assistantRef.content) {
          messages.value = messages.value.filter((item) => item !== assistantRef)
        }
      } else if (streamError) {
        assistantRef.content = assistantRef.content || `AI 生成失败：${streamError}`
        assistantRef.modelAvailable = false
        error.value = streamError
      } else if (!assistantRef.content) {
        assistantRef.content = 'AI 没有返回内容，请稍后重试。'
        assistantRef.modelAvailable = false
      }
      streaming.value = false
      await refreshConversations()
    }
  }

  function stop() {
    if (!controller) return
    const current = controller
    if (activeId.value) aiApi.cancelChat(activeId.value).catch(() => null)
    current.stopped = true
    current.abort()
  }

  async function feedback(message: AiMessage, value: string) {
    if (!activeId.value || String(message.id).startsWith('tmp')) return
    const next = message.feedback === value ? 'NONE' : value
    try {
      const updated = await aiApi.feedback(activeId.value, message.id, next)
      message.feedback = updated.feedback || null
    } catch (e) {
      error.value = e instanceof Error ? e.message : '评价失败'
    }
  }

  async function regenerate(message: AiMessage) {
    if (!activeId.value || regenerating.value || streaming.value) return
    regenerating.value = true
    try {
      const result = await aiApi.regenerate(activeId.value)
      message.id = result.messageId ? String(result.messageId) : message.id
      message.content = result.answer || ''
      message.citations = result.citations || []
      message.modelAvailable = result.modelAvailable !== false
      message.feedback = null
      message.stopped = false
      message.completedAt = new Date().toISOString()
      await refreshConversations()
    } catch (e) {
      error.value = e instanceof Error ? e.message : '重新生成失败'
    } finally {
      regenerating.value = false
    }
  }

  async function rename(id: string, title: string) {
    const updated = await aiApi.renameConversation(id, title)
    const item = conversations.value.find((entry) => String(entry.id) === String(id))
    if (item) item.title = updated.title
  }

  async function remove(id: string) {
    await aiApi.deleteConversation(id)
    conversations.value = conversations.value.filter((item) => String(item.id) !== String(id))
    if (String(activeId.value) === String(id)) {
      activeId.value = ''
      messages.value = []
      scope.value = null
      if (conversations.value.length) await openConversation(String(conversations.value[0].id))
    }
  }

  function lastAssistantIndex() {
    for (let i = messages.value.length - 1; i >= 0; i -= 1) {
      if (messages.value[i].role === 'assistant') return i
    }
    return -1
  }

  return {
    conversations,
    activeId,
    messages,
    scope,
    loading,
    messagesLoading,
    streaming,
    regenerating,
    hasEarlier,
    error,
    activeConversation,
    activeTitle,
    scopeLabel,
    loadConversations,
    openConversation,
    loadEarlier,
    createConversation,
    loadScope,
    send,
    stop,
    feedback,
    regenerate,
    rename,
    remove,
    lastAssistantIndex
  }
})
