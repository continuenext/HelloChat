export interface KbFolder {
  id: string
  kbId: string
  parentId?: string
  name: string
  path?: string
  depth: number
  documentCount: number
  children: KbFolder[]
}

export interface KbTree {
  kbId: string
  kbName: string
  scope?: string
  ownerId?: string
  mine?: boolean
  folders: KbFolder[]
}

export interface KbDocument {
  id: string
  kbId: string
  title: string
  fileName?: string
  sourceType?: string
  sizeBytes?: number
  status: string
  errorMessage?: string
  chunkCount: number
  version: number
  createdAt?: string
  folderId?: string
  folderPath?: string
}
