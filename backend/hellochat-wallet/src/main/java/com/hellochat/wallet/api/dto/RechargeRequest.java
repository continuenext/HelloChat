package com.hellochat.wallet.api.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record RechargeRequest(
        @NotNull(message = "充值金额不能为空")
        @Min(value = 1, message = "充值金额至少 1 分")
        Long amountCents,
        @NotBlank(message = "clientRequestId 不能为空")
        @Size(max = 64, message = "clientRequestId 不能超过 64 字符")
        String clientRequestId
) {
}
