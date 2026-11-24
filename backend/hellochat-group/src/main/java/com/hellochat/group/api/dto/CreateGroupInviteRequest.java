package com.hellochat.group.api.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

public record CreateGroupInviteRequest(
        @Min(value = 1, message = "有效期至少 1 小时")
        @Max(value = 720, message = "有效期最多 720 小时")
        Integer expireHours,

        @Min(value = 1, message = "使用次数至少为 1")
        @Max(value = 1000, message = "使用次数最多为 1000")
        Integer maxUses
) {
}
