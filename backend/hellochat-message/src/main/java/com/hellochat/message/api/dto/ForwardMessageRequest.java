package com.hellochat.message.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

public record ForwardMessageRequest(
        @NotBlank(message = "requestId 不能为空")
        @Size(max = 32, message = "requestId 不能超过 32 字符")
        String requestId,

        @NotEmpty(message = "至少选择一个目标会话")
        @Size(max = 20, message = "一次最多转发到 20 个会话")
        List<Long> targetConversationIds
) {
}
