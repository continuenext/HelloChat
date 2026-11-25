package com.hellochat.moment.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record HandleMomentReportRequest(
        @NotBlank(message = "处理动作不能为空")
        @Size(max = 16, message = "处理动作不合法")
        String action
) {
}
