export interface AiCitation {
  title: string
  snippet?: string
  score?: number
  documentId?: string
  kbId?: string
  pageNo?: number
  sectionTitle?: string
  chunkId?: string
  folderPath?: string
}

export interface AiMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  citations: AiCitation[]
  modelAvailable: boolean
  feedback?: string | null
  createdAt?: string
  completedAt?: string
  thinking?: boolean
  streaming?: boolean
  stopped?: boolean
}

export interface AiConversation {
  id: string
  title: string
  preview?: string
  lastMessageAt?: string
  createdAt?: string
  updatedAt?: string
}

export interface KbScopeItem {
  kbId: string
  kbName: string
  scope?: string
  wholeKb?: boolean
  folders?: Array<{ id: string; name: string }>
}

export interface KbScope {
  sessionId: string
  defaultScope: boolean
  items: KbScopeItem[]
}

export interface AiChatResult {
  sessionId: string
  answer: string
  modelAvailable: boolean
  citations: AiCitation[]
  messageId?: string
}
