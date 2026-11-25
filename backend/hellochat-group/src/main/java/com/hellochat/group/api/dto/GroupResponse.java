package com.hellochat.group.api.dto;

public record GroupResponse(
        Long id,
        Long conversationId,
        String name,
        String avatarUrl,
        Long ownerId,
        String notice,
        String joinMode,
        boolean muteAll,
        int maxMembers,
        long memberCount,
        String myRole,
        String createdAt
) {
}
