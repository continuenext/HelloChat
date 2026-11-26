package com.hellochat.ai.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AiChatRequest(
        // 现在 sessionId 就是 AI 会话 ID；保留字段名兼容旧客户端
        @NotBlank(message = "请选择 AI 会话")
        @Size(max = 64, message = "sessionId 不能超过 64 字符")
        String sessionId,
        @Size(max = 64, message = "clientRequestId 不能超过 64 字符")
        String clientRequestId,
        @NotBlank(message = "消息不能为空")
        @Size(max = 4000, message = "消息不能超过 4000 字")
        String message
) {
}
