export interface MomentAuthor {
  id: string
  username: string
  nickname?: string
  avatarUrl?: string
}

export interface MomentComment {
  id: string
  author: MomentAuthor
  content: string
  parentId?: string
  replyToUserId?: string
  replyToName?: string
  createdAt?: string
}

export interface Moment {
  id: string
  author: MomentAuthor
  content: string
  images: string[]
  visibility: string
  createdAt?: string
  likeCount: number
  likedByMe: boolean
  likeUserNames: string[]
  comments: MomentComment[]
}

export interface FeedResponse {
  moments: Moment[]
  nextBeforeId?: string | null
}

export interface LikeResponse {
  liked: boolean
  likeCount: number
}
