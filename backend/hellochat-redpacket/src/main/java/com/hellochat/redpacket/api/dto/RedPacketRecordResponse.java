package com.hellochat.redpacket.api.dto;

public record RedPacketRecordResponse(
        Long userId,
        String nickname,
        Long amountCents,
        String claimedAt
) {
}
