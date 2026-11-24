package com.hellochat.group.api.dto;

import jakarta.validation.constraints.Size;

public record JoinGroupRequest(
        @Size(max = 128, message = "申请说明不能超过 128 字")
        String message
) {
}
