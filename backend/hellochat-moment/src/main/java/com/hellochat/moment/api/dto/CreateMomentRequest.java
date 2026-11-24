package com.hellochat.moment.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;

public record CreateMomentRequest(
        @NotBlank(message = "内容不能为空")
        @Size(max = 2000, message = "内容不能超过 2000 字")
        String content,

        @Size(max = 9, message = "图片最多 9 张")
        List<@Size(max = 512, message = "图片 URL 过长") String> images,

        @Size(max = 16, message = "可见性参数过长")
        String visibility
) {
}
