package com.hellochat.ai.api.dto;

import jakarta.validation.constraints.Size;

public record CreateAiConversationRequest(
        @Size(max = 100, message = "会话标题不能超过 100 字")
        String title
) {
}
