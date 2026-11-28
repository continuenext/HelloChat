import { ref } from 'vue'
import { defineStore } from 'pinia'
import { WSClient, type WsFrame, type WsStatus } from '@/shared/realtime/ws'
import { useChatStore } from '@/features/chat/stores/chat'
import { useNotificationStore } from '@/features/notifications/store'
import type { ChatMessage } from '@/features/chat/types'

export const useRealtimeStore = defineStore('realtime', () => {
  const status = ref<WsStatus>('offline')
  let client: WSClient | null = null

  function frameToMessage(frame: WsFrame): ChatMessage | null {
    if (!frame.serverMsgId || !frame.conversationId) return null
    return {
      id: String(frame.serverMsgId),
      conversationId: String(frame.conversationId),
      seq: Number(frame.seq || 0),
      senderId: String(frame.senderId || ''),
      type: String(frame.contentType || 'TEXT'),
      content: String(frame.content ?? ''),
      clientMsgId: frame.clientMsgId ? String(frame.clientMsgId) : undefined,
      extra: frame.extra ? String(frame.extra) : undefined,
      createdAt: frame.createdAt ? String(frame.createdAt) : undefined
    }
  }

  function onFrame(frame: WsFrame) {
    const chat = useChatStore()
    if (frame.type === 'PUSH') {
      const message = frameToMessage(frame)
      if (message) chat.receiveMessage(message)
    } else if (frame.type === 'NOTIFY') {
      useNotificationStore().increment()
    }
  }

  function connect() {
    if (client) return
    client = new WSClient({
      onFrame,
      onStatus: (value) => { status.value = value },
      onOpen: () => { status.value = 'online' },
      onAuthLost: () => {
        status.value = 'offline'
        window.dispatchEvent(new CustomEvent('hellochat:auth-lost'))
      }
    })
    client.connect()
  }

  function disconnect() {
    client?.close()
    client = null
    status.value = 'offline'
  }

  return { status, connect, disconnect }
})
