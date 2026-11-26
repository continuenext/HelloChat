package com.hellochat.ai.api.dto;

public record AiQuotaResponse(
        long limit,
        long used,
        long remaining,
        String date
) {
}
