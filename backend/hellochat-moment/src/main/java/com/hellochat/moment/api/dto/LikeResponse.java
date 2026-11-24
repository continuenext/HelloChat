package com.hellochat.moment.api.dto;

public record LikeResponse(
        boolean liked,
        int likeCount
) {
}
