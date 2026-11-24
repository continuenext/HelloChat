package com.hellochat.group.api.dto;

public record GroupInvitePreviewResponse(
        Long groupId,
        Long conversationId,
        String name,
        String avatarUrl,
        String ownerName,
        long memberCount,
        String joinMode,
        boolean member
) {
}
