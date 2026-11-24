package com.hellochat.ai.api.dto;

public record AiChatResponse(
        String sessionId,
        String answer,
        boolean modelAvailable
) {
}
