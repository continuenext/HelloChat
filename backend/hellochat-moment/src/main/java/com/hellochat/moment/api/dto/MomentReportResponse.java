package com.hellochat.moment.api.dto;

import com.hellochat.contact.api.dto.UserSummary;

import java.util.List;

public record MomentReportResponse(
        Long id,
        Long momentId,
        UserSummary reporter,
        UserSummary author,
        String reason,
        String content,
        List<String> images,
        int status,
        String action,
        String createdAt,
        String handledAt
) {
}
