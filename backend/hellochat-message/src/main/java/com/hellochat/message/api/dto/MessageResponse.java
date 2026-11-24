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
        String createdAt,
        String extra,
        boolean recalled
) {
    public static MessageResponse from(Message message) {
        boolean recalled = message.isRecalled();
        return new MessageResponse(
                message.getId(),
                message.getConversationId(),
                message.getSeq() == null ? 0L : message.getSeq(),
                message.getSenderId(),
                message.getType(),
                recalled ? "" : message.getContent(),
                message.getClientMsgId(),
                message.getCreatedAt() == null ? null : message.getCreatedAt().toString(),
                recalled ? null : message.getExtra(),
                recalled
        );
    }
}
