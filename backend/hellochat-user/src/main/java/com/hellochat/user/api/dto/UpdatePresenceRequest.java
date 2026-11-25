package com.hellochat.user.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record UpdatePresenceRequest(
        @NotBlank(message = "在线状态不能为空")
        @Size(max = 16, message = "在线状态不合法")
        String mode
) {
}
