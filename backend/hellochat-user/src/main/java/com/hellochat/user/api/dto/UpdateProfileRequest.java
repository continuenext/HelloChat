package com.hellochat.user.api.dto;

import jakarta.validation.constraints.Size;

public record UpdateProfileRequest(
        @Size(max = 32, message = "昵称长度不能超过 32") String nickname,
        @Size(max = 255, message = "签名长度不能超过 255") String signature,
        @Size(max = 512, message = "头像 URL 长度不能超过 512") String avatarUrl
) {
}
