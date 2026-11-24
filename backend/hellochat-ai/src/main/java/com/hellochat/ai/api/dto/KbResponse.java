package com.hellochat.ai.api.dto;

public record KbResponse(
        Long id,
        String name,
        String description,
        String visibility,
        String scope,
        Long ownerId,
        Long groupId,
        String groupName,
        boolean canWrite,
        boolean canManage,
        String status,
        long documentCount,
        String createdAt
) {
}
