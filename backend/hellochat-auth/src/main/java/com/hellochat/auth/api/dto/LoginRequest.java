package com.hellochat.auth.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record LoginRequest(
        @NotBlank(message = "账号不能为空") String account,
        @NotBlank(message = "密码不能为空") String password,
        @Size(max = 64, message = "设备 ID 过长") String deviceId,
        @Size(max = 64, message = "设备名称过长") String deviceName
) {
}
