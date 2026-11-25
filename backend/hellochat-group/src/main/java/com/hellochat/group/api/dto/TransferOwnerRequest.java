package com.hellochat.group.api.dto;

import jakarta.validation.constraints.NotNull;

public record TransferOwnerRequest(
        @NotNull(message = "新群主不能为空") Long userId
) {
}
