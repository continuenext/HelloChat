package com.hellochat.redpacket.api.dto;

public record RedPacketClaimStatusResponse(
        Long packetId,
        boolean claimed,
        Long amountCents
) {
}
