package com.hellochat.contact.api.dto;

import com.hellochat.user.domain.User;

public record UserSummary(
        Long id,
        String username,
        String nickname,
        String avatarUrl,
        String signature
) {
    public static UserSummary from(User user) {
        return new UserSummary(
                user.getId(),
                user.getUsername(),
                user.getNickname(),
                user.getAvatarUrl(),
                user.getSignature()
        );
    }
}
