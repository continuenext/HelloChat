package com.hellochat.ai.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record UpdateKbFolderRequest(
        @NotBlank @Size(max = 64) String name
) {
}
