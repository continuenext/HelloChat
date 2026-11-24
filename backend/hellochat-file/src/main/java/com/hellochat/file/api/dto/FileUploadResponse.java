package com.hellochat.file.api.dto;

public record FileUploadResponse(
        String objectKey,
        String url,
        String contentType,
        long sizeBytes
) {
}
