package com.hellochat.group.api.dto;

import jakarta.validation.constraints.NotBlank;

public record SetRoleRequest(
        @NotBlank(message = "role 不能为空") String role
) {
}
