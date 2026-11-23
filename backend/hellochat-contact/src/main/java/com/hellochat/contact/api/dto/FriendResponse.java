package com.hellochat.contact.api.dto;

public record FriendResponse(
        Long userId,
        String username,
        String nickname,
        String avatarUrl,
        String signature,
        String remark
) {
}
