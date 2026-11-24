package com.hellochat.ai.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record KbAclRequest(
        @NotBlank(message = "用户名不能为空")
        @Size(max = 64, message = "用户名不合法")
        String username,

        @NotBlank(message = "权限不能为空")
        @Size(max = 16, message = "权限不合法")
        String permission
) {
}
