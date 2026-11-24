package com.hellochat.group.api.dto;

public record GroupJoinResult(
        String result,
        Long groupId,
        Long conversationId,
        Long requestId,
        String message
) {
}
