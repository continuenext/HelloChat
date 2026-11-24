package com.hellochat.group.api.dto;

public record GroupJoinRequestResponse(
        Long id,
        Long userId,
        String username,
        String nickname,
        String avatarUrl,
        String message,
        int status,
        String createdAt
) {
}
