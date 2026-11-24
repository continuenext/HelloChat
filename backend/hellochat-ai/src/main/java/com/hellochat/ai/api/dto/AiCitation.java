package com.hellochat.ai.api.dto;

/**
 * 知识库引用来源；只暴露展示所需信息，不返回向量或内部存储对象。
 */
public record AiCitation(
        String title,
        String snippet,
        Double score,
        Long documentId,
        Long kbId,
        Integer pageNo,
        String sectionTitle,
        String chunkId
) {
    public AiCitation(String title, String snippet, Double score) {
        this(title, snippet, score, null, null, null, null, null);
    }
}
