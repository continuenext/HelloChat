package com.hellochat.ai.api.dto;

import java.util.List;

public record KbScopeResponse(
        String sessionId,
        boolean defaultScope,
        List<KbScopeItemResponse> items
) {
}
