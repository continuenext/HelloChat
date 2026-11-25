package com.hellochat.contact.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateFriendTagRequest(
        @NotBlank(message = "标签名称不能为空")
        @Size(max = 32, message = "标签名称不能超过 32 字")
        String name
) {
}
