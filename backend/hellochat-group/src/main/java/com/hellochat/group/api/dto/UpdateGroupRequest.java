package com.hellochat.group.api.dto;

import jakarta.validation.constraints.Size;

public record UpdateGroupRequest(
        @Size(max = 64, message = "群名称不能超过 64 字") String name,
        @Size(max = 512, message = "群公告不能超过 512 字") String notice
) {
}
