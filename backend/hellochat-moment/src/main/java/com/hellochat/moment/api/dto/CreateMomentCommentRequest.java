package com.hellochat.moment.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateMomentCommentRequest(
        @NotBlank(message = "评论内容不能为空")
        @Size(max = 500, message = "评论不能超过 500 字")
        String content,

        Long parentId,

        Long replyToUserId
) {
}
