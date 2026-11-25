package com.hellochat.auth.api.dto;

public record SessionResponse(
        String sessionId,
        String deviceId,
        String deviceName,
        String ip,
        String userAgent,
        String createdAt,
        String lastSeenAt,
        boolean current
) {
}
