package com.hellochat.contact.api.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record SendFriendRequest(
        @NotNull(message = "toUserId 不能为空") Long toUserId,
        @Size(max = 64, message = "验证消息不能超过 64 字") String message
) {
}
