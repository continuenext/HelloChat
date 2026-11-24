package com.hellochat.moment.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record ReportMomentRequest(
        @NotBlank(message = "举报原因不能为空")
        @Size(max = 200, message = "举报原因不能超过 200 字")
        String reason
) {
}
