package com.hellochat.user.api.dto;

import com.hellochat.user.domain.User;

public record UserProfileResponse(
        Long id,
        String username,
        String nickname,
        String avatarUrl,
        String signature,
        Integer status,
        String role
) {
    public static UserProfileResponse from(User user) {
        return new UserProfileResponse(
                user.getId(),
                user.getUsername(),
                user.getNickname(),
                user.getAvatarUrl(),
                user.getSignature(),
                user.getStatus(),
                user.getPlatformRole() == null ? "USER" : user.getPlatformRole()
        );
    }
}
