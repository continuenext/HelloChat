package com.hellochat.ai.api.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;

public record KbScopeRequest(
        @NotBlank @Size(max = 64) String sessionId,
        @Valid List<KbScopeItemRequest> items
) {
}
