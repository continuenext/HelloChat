package com.hellochat.redpacket.api.dto;

public record ClaimResponse(
        Long packetId,
        Long amountCents,
        long remainCount,
        boolean alreadyClaimed
) {
}

