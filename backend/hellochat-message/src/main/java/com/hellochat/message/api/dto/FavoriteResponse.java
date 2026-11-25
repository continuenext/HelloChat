package com.hellochat.message.api.dto;

public record FavoriteResponse(
        Long id,
        Long conversationId,
        Long messageId,
        String messageType,
        String content,
        String extra,
        Long senderId,
        String senderName,
        String createdAt
) {
}
