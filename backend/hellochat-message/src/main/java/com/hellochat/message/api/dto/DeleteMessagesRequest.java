package com.hellochat.message.api.dto;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

public record DeleteMessagesRequest(
        @NotEmpty(message = "messageIds 不能为空")
        @Size(max = 100, message = "一次最多删除 100 条消息")
        List<Long> messageIds
) {
}
