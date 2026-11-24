package com.hellochat.ai.api.dto;

public record KbDocumentVersionResponse(
        Long id,
        int version,
        String title,
        String fileName,
        String sourceType,
        long sizeBytes,
        String status,
        String errorMessage,
        int chunkCount,
        boolean current,
        String createdAt
) {
}
