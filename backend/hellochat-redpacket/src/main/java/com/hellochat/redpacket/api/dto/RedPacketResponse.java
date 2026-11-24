package com.hellochat.redpacket.api.dto;

public record RedPacketResponse(
        Long id,
        Long conversationId,
        Long senderId,
        String type,
        Long totalAmountCents,
        int count,
        String blessing,
        String status,
        long remainCount,
        String expireAt,
        Long messageId
) {
}
