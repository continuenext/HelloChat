package com.hellochat.ai.api.dto;

public record AiConversationResponse(
        Long id,
        String title,
        String preview,
        String lastMessageAt,
        String createdAt,
        String updatedAt
) {
}
