package com.hellochat.ai.api.dto;

import java.util.List;

public record AiSearchResponse(
        List<String> hits
) {
}
