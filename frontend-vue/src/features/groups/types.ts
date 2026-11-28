export interface GroupMember {
  userId: string
  username: string
  nickname?: string
  avatarUrl?: string
  role: string
  muteUntil?: string
  joinedAt?: string
}

export interface GroupDetail {
  id: string
  conversationId: string
  name: string
  avatarUrl?: string
  ownerId: string
  notice?: string
  joinMode?: string
  muteAll: boolean
  maxMembers: number
  myMuteUntil?: string
  memberCount: number
  myRole: string
  members: GroupMember[]
  createdAt?: string
}
