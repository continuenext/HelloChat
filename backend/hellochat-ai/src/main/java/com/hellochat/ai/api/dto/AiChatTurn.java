package com.hellochat.ai.api.dto;

public record AiChatTurn(
        String role,
        String content,
        String createdAt
) {
}
