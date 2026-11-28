import { request } from '@/shared/api/http'

export interface RedPacketMessage {
  packetId?: string | null
  blessing?: string
  type?: string
  count?: number
  totalAmountCents?: number
  claimed?: boolean
}

export interface RedPacketDetail {
  id: string
  conversationId: string
  senderId: string
  type: string
  totalAmountCents: number
  totalCount: number
  remainAmountCents: number
  remainCount: number
  blessing: string
  status: string
  createdAt?: string
  claimedByMe: boolean
  myAmountCents?: number
  claimedCount: number
  claimedAmountCents: number
  records: Array<{ userId: string; nickname?: string; amountCents: number; claimedAt?: string }>
}

export function createRedPacket(conversationId: string, body: {
  type: string
  totalAmountCents: number
  count: number
  blessing: string
}) {
  return request<{ id: string; messageId?: string }>('/redpackets', {
    method: 'POST',
    body: {
      conversationId,
      type: body.type,
      totalAmountCents: body.totalAmountCents,
      count: body.count,
      blessing: body.blessing,
      clientRequestId: `rp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
    }
  })
}

export function claimRedPacket(packetId: string) {
  return request<{ packetId: string; amountCents: number; remainCount: number; alreadyClaimed: boolean }>(
    `/redpackets/${encodeURIComponent(packetId)}/claim`, { method: 'POST' }
  )
}

export function redPacketDetail(packetId: string) {
  return request<RedPacketDetail>(`/redpackets/${encodeURIComponent(packetId)}`)
}
