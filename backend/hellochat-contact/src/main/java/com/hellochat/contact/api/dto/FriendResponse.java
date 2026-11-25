package com.hellochat.contact.api.dto;

import java.util.List;

public record FriendResponse(
        Long userId,
        String username,
        String nickname,
        String avatarUrl,
        String signature,
        String remark,
        boolean starred,
        String presence,
        List<FriendTagResponse> tags
) {
}
