package com.hellochat.ai.api.dto;

import java.util.List;

public record AiStatusResponse(
        boolean enabled,
        String model,
        boolean ragReady,
        String vectorStore,
        List<String> mcpTools
) {
}

