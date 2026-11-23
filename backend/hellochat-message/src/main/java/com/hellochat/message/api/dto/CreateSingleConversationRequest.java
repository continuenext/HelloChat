package com.hellochat.message.api.dto;

import jakarta.validation.constraints.NotNull;

public record CreateSingleConversationRequest(
        @NotNull(message = "peerUserId 不能为空") Long peerUserId
) {
}
