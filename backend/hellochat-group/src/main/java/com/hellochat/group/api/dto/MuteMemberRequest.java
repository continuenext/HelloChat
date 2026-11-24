package com.hellochat.group.api.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

public record MuteMemberRequest(
        @NotNull(message = "durationSeconds 不能为空")
        @Min(value = 60, message = "禁言至少 1 分钟")
        @Max(value = 604800, message = "禁言最多 7 天")
        Integer durationSeconds
) {
}
