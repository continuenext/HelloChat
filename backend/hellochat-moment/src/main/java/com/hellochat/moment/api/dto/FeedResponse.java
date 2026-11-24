package com.hellochat.moment.api.dto;

import java.util.List;

public record FeedResponse(
        List<MomentResponse> moments,
        Long nextBeforeId
) {
}
