package com.hellochat.redpacket.api.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record CreateRedPacketRequest(
        @NotNull(message = "conversationId 不能为空") Long conversationId,
        @NotBlank(message = "红包类型不能为空") String type,
        @NotNull(message = "金额不能为空")
        @Min(value = 1, message = "金额至少 1 分")
        Long totalAmountCents,
        @NotNull(message = "红包个数不能为空")
        @Min(value = 1, message = "红包个数至少 1")
        @Max(value = 100, message = "红包个数最多 100")
        Integer count,
        @Size(max = 64, message = "祝福语不能超过 64 字") String blessing,
        @NotBlank(message = "clientRequestId 不能为空")
        @Size(max = 64, message = "clientRequestId 不能超过 64 字符")
        String clientRequestId
) {
}
