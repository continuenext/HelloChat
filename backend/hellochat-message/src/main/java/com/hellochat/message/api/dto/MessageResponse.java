package com.hellochat.message.api.dto;

import com.hellochat.message.domain.Message;

public record MessageResponse(
        Long id,
        Long conversationId,
        long seq,
        Long senderId,
        String type,
        String content,
        String clientMsgId,
        String createdAt
) {
    public static MessageResponse from(Message message) {
        return new MessageResponse(
                message.getId(),
                message.getConversationId(),
                message.getSeq() == null ? 0L : message.getSeq(),
                message.getSenderId(),
                message.getType(),
                message.getContent(),
                message.getClientMsgId(),
                message.getCreatedAt() == null ? null : message.getCreatedAt().toString()
        );
    }
}
