package com.hellochat.ai.api.dto;

import java.util.List;

public record AiHistoryResponse(
        String sessionId,
        List<AiChatTurn> turns
) {
}
