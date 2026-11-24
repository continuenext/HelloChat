package com.hellochat.group.api.dto;

public record GroupInviteResponse(
        String code,
        String url,
        String qrDataUrl,
        String expireAt,
        Integer maxUses,
        int usedCount
) {
}
