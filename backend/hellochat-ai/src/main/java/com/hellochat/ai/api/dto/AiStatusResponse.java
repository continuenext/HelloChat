package com.hellochat.ai.api.dto;

public record AiStatusResponse(
        boolean enabled,
        String model,
        boolean ragReady
) {
}
