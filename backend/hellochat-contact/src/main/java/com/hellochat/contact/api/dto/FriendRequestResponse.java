package com.hellochat.contact.api.dto;

public record FriendRequestResponse(
        Long id,
        UserSummary fromUser,
        String message,
        Integer status,
        String createdAt
) {
}
