package com.hellochat.group.api.dto;

import java.util.List;

public record GroupDetailResponse(
        Long id,
        Long conversationId,
        String name,
        String avatarUrl,
        Long ownerId,
        String notice,
        String joinMode,
        boolean muteAll,
        String myMuteUntil,
        long memberCount,
        String myRole,
        List<GroupMemberResponse> members,
        String createdAt
) {
}
