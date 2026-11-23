package com.hellochat.message.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record SendMessageRequest(
        @NotBlank(message = "clientMsgId 不能为空")
        @Size(max = 64, message = "clientMsgId 不能超过 64 字符")
        String clientMsgId,

        @NotBlank(message = "contentType 不能为空")
        String contentType,

        @NotBlank(message = "消息内容不能为空")
        @Size(max = 4000, message = "消息内容不能超过 4000 字")
        String content
) {
}
