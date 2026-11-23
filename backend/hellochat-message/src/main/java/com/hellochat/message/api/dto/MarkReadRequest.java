package com.hellochat.message.api.dto;

import jakarta.validation.constraints.PositiveOrZero;

public record MarkReadRequest(
        @PositiveOrZero(message = "seq 不能为负数") long seq
) {
}
