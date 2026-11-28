export interface Friend {
  userId: string
  username: string
  nickname?: string
  avatarUrl?: string
  signature?: string
  remark?: string
  starred?: boolean
  presence?: string
  tags?: Array<{ id: string; name: string }>
}

export interface FriendRequest {
  id: string
  fromUser: {
    id: string
    username: string
    nickname?: string
    avatarUrl?: string
  }
  message?: string
  status: number
  createdAt?: string
}

export interface SearchUser {
  id: string
  username: string
  nickname?: string
  avatarUrl?: string
  signature?: string
}

export interface FriendTag {
  id: string
  name: string
}

export interface BlacklistUser {
  userId: string
  username: string
  nickname?: string
  avatarUrl?: string
  blockedAt?: string
}
