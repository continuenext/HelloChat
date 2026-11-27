package com.hellochat.ai.api.dto;

import java.util.List;

public record AiChatResponse(
        String sessionId,
        String answer,
        boolean modelAvailable,
        List<AiCitation> citations,
        Long messageId
) {
}

