package com.hellochat.contact.api.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;

public record SetFriendTagsRequest(
        @NotNull(message = "tagIds 不能为空")
        @Size(max = 20, message = "一个好友最多选择 20 个标签")
        List<Long> tagIds
) {
}
