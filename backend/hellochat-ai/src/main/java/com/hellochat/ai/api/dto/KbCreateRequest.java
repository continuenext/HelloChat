package com.hellochat.ai.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record KbCreateRequest(
        @NotBlank(message = "知识库名称不能为空")
        @Size(max = 64, message = "知识库名称不能超过 64 字")
        String name,

        @Size(max = 512, message = "描述不能超过 512 字")
        String description,

        @Size(max = 16, message = "visibility 不合法")
        String visibility,

        @Size(max = 16, message = "scope 不合法")
        String scope,

        Long groupId
) {
}
