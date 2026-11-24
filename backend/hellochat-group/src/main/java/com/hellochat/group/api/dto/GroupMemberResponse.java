package com.hellochat.group.api.dto;

public record GroupMemberResponse(
        Long userId,
        String username,
        String nickname,
        String avatarUrl,
        String role,
        String muteUntil,
        String joinedAt
) {
}
