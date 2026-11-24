package com.hellochat.group.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

public record CreateGroupRequest(
        @NotBlank(message = "群名称不能为空")
        @Size(max = 64, message = "群名称不能超过 64 字")
        String name,

        @NotEmpty(message = "至少邀请一位成员")
        List<Long> memberIds,

        @Size(max = 16, message = "joinMode 不合法")
        String joinMode
) {
}
