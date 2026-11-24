package com.hellochat.moment.api.dto;

import com.hellochat.contact.api.dto.UserSummary;

public record MomentCommentResponse(
        Long id,
        UserSummary author,
        String content,
        Long replyToUserId,
        String createdAt
) {
}
