package com.hellochat.ai.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record KbSearchRequest(
        @NotBlank(message = "检索内容不能为空")
        @Size(max = 2000, message = "检索内容不能超过 2000 字")
        String query
) {
}
