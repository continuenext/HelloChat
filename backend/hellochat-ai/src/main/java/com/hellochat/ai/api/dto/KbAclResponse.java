package com.hellochat.ai.api.dto;

public record KbAclResponse(
        Long userId,
        String username,
        String nickname,
        String permission,
        String createdAt
) {
}
