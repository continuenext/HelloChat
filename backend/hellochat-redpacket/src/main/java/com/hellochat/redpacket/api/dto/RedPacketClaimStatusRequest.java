package com.hellochat.redpacket.api.dto;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

public record RedPacketClaimStatusRequest(
        @NotEmpty(message = "packetIds 不能为空")
        @Size(max = 100, message = "一次最多查询 100 个红包")
        List<Long> packetIds
) {
}
