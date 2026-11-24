package com.hellochat.redpacket.api.dto;

import java.util.List;

public record RedPacketDetailResponse(
        Long id,
        Long conversationId,
        Long senderId,
        String type,
        Long totalAmountCents,
        int totalCount,
        long remainAmountCents,
        long remainCount,
        long refundAmountCents,
        String refundedAt,
        String blessing,
        String status,
        String expireAt,
        String createdAt,
        boolean claimedByMe,
        Long myAmountCents,
        int claimedCount,
        long claimedAmountCents,
        List<RedPacketRecordResponse> records
) {
}
