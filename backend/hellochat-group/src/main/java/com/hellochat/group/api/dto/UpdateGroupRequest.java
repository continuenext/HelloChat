package com.hellochat.group.api.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;

public record UpdateGroupRequest(
        @Size(max = 64, message = "群名称不能超过 64 字") String name,
        @Size(max = 512, message = "群公告不能超过 512 字") String notice,
        @Size(max = 16, message = "joinMode 不合法") String joinMode,
        Boolean muteAll,
        @Size(max = 512, message = "群头像地址过长") String avatarUrl,
        @Min(value = 2, message = "群成员上限不能小于 2")
        @Max(value = 500, message = "群成员上限不能超过 500")
        Integer maxMembers
) {
    public UpdateGroupRequest(String name, String notice) {
        this(name, notice, null, null, null, null);
    }
}
