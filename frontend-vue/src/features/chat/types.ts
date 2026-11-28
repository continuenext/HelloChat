export interface UserSummary {
  id: string
  username: string
  nickname?: string
  avatarUrl?: string
  signature?: string
}

export interface ChatMessage {
  id: string
  conversationId: string
  seq: number
  senderId: string
  type: string
  content: string
  clientMsgId?: string
  createdAt?: string
  extra?: string
  recalled?: boolean
}

export interface Conversation {
  conversationId: string
  type: 'single' | 'group' | string
  peer?: UserSummary
  name?: string
  memberCount?: number
  lastSeq: number
  unreadCount: number
  lastMessage?: ChatMessage
  updatedAt?: string
}

export interface HistoryResponse {
  messages: ChatMessage[]
  nextBeforeSeq?: number | null
}
