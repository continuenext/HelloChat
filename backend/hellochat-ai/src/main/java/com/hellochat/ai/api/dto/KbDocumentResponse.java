package com.hellochat.ai.api.dto;

public record KbDocumentResponse(
        Long id,
        Long kbId,
        String title,
        String fileName,
        String sourceType,
        long sizeBytes,
        String status,
        String errorMessage,
        int chunkCount,
        int version,
        String createdAt,
        Long folderId,
        String folderPath
) {
}
