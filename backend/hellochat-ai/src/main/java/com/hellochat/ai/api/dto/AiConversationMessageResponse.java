package com.hellochat.ai.api.dto;

import java.util.List;

public record AiConversationMessageResponse(
        Long id,
        String role,
        String content,
        List<AiCitation> citations,
        boolean modelAvailable,
        String createdAt,
        String feedback
) {
}
