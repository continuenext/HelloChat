package com.hellochat.group.api.dto;

import jakarta.validation.constraints.NotEmpty;

import java.util.List;

public record AddGroupMembersRequest(
        @NotEmpty(message = "至少选择一位成员") List<Long> memberIds
) {
}
