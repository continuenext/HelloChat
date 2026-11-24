package com.hellochat.moment.api.dto;

import com.hellochat.contact.api.dto.UserSummary;

import java.util.List;

public record MomentResponse(
        Long id,
        UserSummary author,
        String content,
        List<String> images,
        String visibility,
        String createdAt,
        int likeCount,
        boolean likedByMe,
        List<String> likeUserNames,
        List<MomentCommentResponse> comments
) {
}
