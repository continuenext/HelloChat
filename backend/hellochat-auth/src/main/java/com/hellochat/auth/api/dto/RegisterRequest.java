package com.hellochat.auth.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record RegisterRequest(
        @NotBlank(message = "用户名不能为空")
        @Size(min = 3, max = 32, message = "用户名长度需为 3-32")
        @Pattern(regexp = "^[a-zA-Z0-9_]+$", message = "用户名只能包含字母、数字和下划线")
        String username,

        @NotBlank(message = "密码不能为空")
        @Size(min = 6, max = 64, message = "密码长度需为 6-64")
        String password,

        @Size(max = 32, message = "昵称长度不能超过 32")
        String nickname,

        @Size(max = 64, message = "设备 ID 过长")
        String deviceId,

        @Size(max = 64, message = "设备名称过长")
        String deviceName
) {
}
