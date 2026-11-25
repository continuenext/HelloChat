package com.hellochat.contact.api.dto;

import jakarta.validation.constraints.Size;

public record UpdateFriendRequest(
        @Size(max = 32, message = "备注不能超过 32 字") String remark,
        Boolean starred
) {
}
