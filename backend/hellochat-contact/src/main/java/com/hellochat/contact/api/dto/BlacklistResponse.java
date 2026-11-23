package com.hellochat.contact.api.dto;

public record BlacklistResponse(
        Long userId,
        String username,
        String nickname,
        String avatarUrl,
        String blockedAt
) {
}
