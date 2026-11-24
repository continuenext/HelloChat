package com.hellochat.ai.api.dto;

public record KbChunkResponse(
        int chunkIndex,
        Integer pageNo,
        String sectionTitle,
        String content
) {
}
