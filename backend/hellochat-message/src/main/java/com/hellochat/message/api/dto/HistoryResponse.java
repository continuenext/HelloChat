package com.hellochat.message.api.dto;

import java.util.List;

public record HistoryResponse(
        List<MessageResponse> messages,
        Long nextBeforeSeq
) {
}
