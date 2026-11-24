package com.hellochat.ai.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AiKnowledgeRequest(
        @NotBlank(message = "标题不能为空")
        @Size(max = 128, message = "标题不能超过 128 字")
        String title,
        @NotBlank(message = "内容不能为空")
        @Size(max = 20000, message = "内容不能超过 20000 字")
        String content
) {
}
