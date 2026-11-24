package com.hellochat.ai.api.dto;

/**
 * 知识库引用来源；只暴露展示所需信息，不返回向量或内部 ID。
 */
public record AiCitation(
        String title,
        String snippet,
        Double score
) {
}
