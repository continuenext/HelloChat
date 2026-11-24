package com.hellochat.ai.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AiChatRequest(
        @Size(max = 64, message = "sessionId 不能超过 64 字符")
        String sessionId,
        @NotBlank(message = "消息不能为空")
        @Size(max = 4000, message = "消息不能超过 4000 字")
        String message
) {
}
