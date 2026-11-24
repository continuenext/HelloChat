package com.hellochat.ai.api.dto;

public record KbResponse(
        Long id,
        String name,
        String description,
        String visibility,
        Long ownerId,
        String status,
        long documentCount,
        String createdAt
) {
}
