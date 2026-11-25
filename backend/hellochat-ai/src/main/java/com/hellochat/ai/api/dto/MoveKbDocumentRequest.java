package com.hellochat.ai.api.dto;

/**
 * folderId 为 null 或 0 表示移回根目录。
 */
public record MoveKbDocumentRequest(Long folderId) {
}
