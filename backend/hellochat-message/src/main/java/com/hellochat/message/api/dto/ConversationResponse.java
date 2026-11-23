package com.hellochat.message.api.dto;

import com.hellochat.contact.api.dto.UserSummary;

public record ConversationResponse(
        Long conversationId,
        String type,
        UserSummary peer,
        String name,
        long memberCount,
        long lastSeq,
        long unreadCount,
        MessageResponse lastMessage,
        String updatedAt
) {
}
