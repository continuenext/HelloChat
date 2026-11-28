import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import * as chatApi from '@/features/chat/api'
import type { ChatMessage, Conversation } from '@/features/chat/types'

function clientId() {
  return `web_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

export const useChatStore = defineStore('chat', () => {
  const conversations = ref<Conversation[]>([])
  const activeId = ref<string>('')
  const messages = ref<ChatMessage[]>([])
  const loading = ref(false)
  const messagesLoading = ref(false)
  const sending = ref(false)
  const uploading = ref(false)
  const error = ref('')

  const activeConversation = computed(() =>
    conversations.value.find((item) => String(item.conversationId) === String(activeId.value)) || null
  )

  const activeTitle = computed(() => {
    const conversation = activeConversation.value
    if (!conversation) return '消息'
    return conversation.name
      || conversation.peer?.nickname
      || conversation.peer?.username
      || (conversation.type === 'group' ? '群聊' : '会话')
  })

  async function loadConversations() {
    loading.value = true
    error.value = ''
    try {
      conversations.value = await chatApi.listConversations()
      if (!activeId.value && conversations.value.length) {
        await openConversation(String(conversations.value[0].conversationId))
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : '加载会话失败'
    } finally {
      loading.value = false
    }
  }

  async function openConversation(id: string) {
    activeId.value = String(id)
    messagesLoading.value = true
    try {
      const result = await chatApi.history(id)
      messages.value = result.messages
      await markActiveRead()
    } catch (e) {
      messages.value = []
      error.value = e instanceof Error ? e.message : '加载消息失败'
    } finally {
      messagesLoading.value = false
    }
  }

  async function loadEarlier() {
    if (!activeId.value || messagesLoading.value || !messages.value.length) return
    const first = messages.value[0]
    messagesLoading.value = true
    try {
      const result = await chatApi.history(activeId.value, first.seq)
      const seen = new Set(messages.value.map((item) => String(item.id)))
      const older = result.messages.filter((item) => !seen.has(String(item.id)))
      messages.value = older.concat(messages.value)
    } finally {
      messagesLoading.value = false
    }
  }

  async function send(content: string, quoteMessageId?: string, mentions: string[] = []) {
    const text = content.trim()
    if (!text || !activeId.value || sending.value) return
    sending.value = true
    const tempId = clientId()
    const optimistic: ChatMessage = {
      id: tempId,
      conversationId: activeId.value,
      seq: Number.MAX_SAFE_INTEGER,
      senderId: 'me',
      type: 'TEXT',
      content: text,
      clientMsgId: tempId,
      createdAt: new Date().toISOString()
    }
    messages.value = messages.value.concat(optimistic)
    try {
      const saved = await chatApi.sendText(activeId.value, text, tempId, quoteMessageId, mentions)
      const index = messages.value.findIndex((item) => item.clientMsgId === tempId)
      if (index >= 0) messages.value[index] = saved
      const current = activeConversation.value
      if (current) {
        current.lastMessage = saved
        current.lastSeq = Math.max(current.lastSeq || 0, saved.seq || 0)
        current.updatedAt = saved.createdAt
      }
      await markActiveRead()
    } catch (e) {
      const index = messages.value.findIndex((item) => item.clientMsgId === tempId)
      if (index >= 0) messages.value.splice(index, 1)
      error.value = e instanceof Error ? e.message : '发送失败'
      throw e
    } finally {
      sending.value = false
    }
  }

  function receiveMessage(message: ChatMessage) {
    if (String(message.conversationId) === String(activeId.value)) {
      const exists = messages.value.some((item) =>
        String(item.id) === String(message.id) ||
        (message.clientMsgId && item.clientMsgId === message.clientMsgId))
      if (!exists) messages.value = messages.value.concat(message)
      markActiveRead().catch(() => null)
    }
    const conversation = conversations.value.find((item) =>
      String(item.conversationId) === String(message.conversationId))
    if (conversation) {
      conversation.lastMessage = message
      conversation.lastSeq = Math.max(conversation.lastSeq || 0, message.seq || 0)
      conversation.updatedAt = message.createdAt
    } else {
      // 新会话或列表尚未同步：后台刷新，不阻塞实时消息
      loadConversations().catch(() => null)
    }
  }

  async function sendAttachment(file: File, kind: 'IMAGE' | 'FILE') {
    if (!activeId.value || sending.value) return
    if (kind === 'IMAGE' && !file.type.startsWith('image/')) throw new Error('请选择图片文件')
    if (kind === 'IMAGE' && file.size > 5 * 1024 * 1024) throw new Error('图片不能超过 5MB')
    if (kind === 'FILE' && file.size > 20 * 1024 * 1024) throw new Error('文件不能超过 20MB')
    uploading.value = true
    sending.value = true
    const tempId = clientId()
    try {
      const uploaded = await chatApi.uploadAttachment(file, kind)
      const content = JSON.stringify({
        url: uploaded.url,
        objectKey: uploaded.objectKey,
        fileName: file.name,
        sizeBytes: uploaded.sizeBytes,
        contentType: uploaded.contentType
      })
      const optimistic: ChatMessage = {
        id: tempId,
        conversationId: activeId.value,
        seq: Number.MAX_SAFE_INTEGER,
        senderId: 'me',
        type: kind,
        content,
        clientMsgId: tempId,
        createdAt: new Date().toISOString()
      }
      messages.value = messages.value.concat(optimistic)
      const saved = await chatApi.sendMessage(activeId.value, tempId, kind, content)
      const index = messages.value.findIndex((item) => item.clientMsgId === tempId)
      if (index >= 0) messages.value[index] = saved
      const current = activeConversation.value
      if (current) {
        current.lastMessage = saved
        current.lastSeq = Math.max(current.lastSeq || 0, saved.seq || 0)
        current.updatedAt = saved.createdAt
      }
      await markActiveRead()
    } finally {
      uploading.value = false
      sending.value = false
    }
  }

  async function recall(message: ChatMessage) {
    await chatApi.recallMessage(message.conversationId, message.id)
    message.recalled = true
    message.content = ''
  }

  async function removeMessage(message: ChatMessage) {
    await removeMessages([message])
  }

  async function removeMessages(items: ChatMessage[]) {
    if (!items.length) return
    await chatApi.deleteMessages(activeId.value, items.map((item) => item.id))
    const ids = new Set(items.map((item) => item.id))
    messages.value = messages.value.filter((item) => !ids.has(item.id))
  }

  async function favorite(message: ChatMessage) {
    await chatApi.favoriteMessage(message.conversationId, message.id)
  }

  async function forward(message: ChatMessage, targetConversationId: string) {
    await chatApi.forwardMessage(message.conversationId, message.id, [targetConversationId])
  }

  async function forwardMany(items: ChatMessage[], targetConversationId: string) {
    for (const message of items) {
      await chatApi.forwardMessage(message.conversationId, message.id, [targetConversationId])
    }
  }

  async function markActiveRead() {
    if (!activeId.value) return
    const last = messages.value[messages.value.length - 1]
    if (!last) return
    try {
      await chatApi.markRead(activeId.value, last.seq)
      const conversation = activeConversation.value
      if (conversation) conversation.unreadCount = 0
    } catch {
      // 已读上报失败不阻断聊天
    }
  }

  return {
    conversations,
    activeId,
    messages,
    loading,
    messagesLoading,
    sending,
    uploading,
    error,
    activeConversation,
    activeTitle,
    loadConversations,
    openConversation,
    loadEarlier,
    send,
    sendAttachment,
    recall,
    removeMessage,
    removeMessages,
    favorite,
    forward,
    forwardMany,
    receiveMessage,
    markActiveRead
  }
})
