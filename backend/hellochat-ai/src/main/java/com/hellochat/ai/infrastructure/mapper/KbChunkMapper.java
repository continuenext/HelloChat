package com.hellochat.ai.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.ai.domain.KbChunk;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface KbChunkMapper extends BaseMapper<KbChunk> {

    /**
     * 使用 ngram 全文索引召回关键词相关切片，只返回 READY 文档。
     */
    @Select("""
            <script>
            SELECT c.id, c.document_id, c.kb_id, c.chunk_index, c.page_no,
                   c.section_title, c.content, c.embedding_id, c.token_count, c.created_at
            FROM hc_ai_kb_chunk c
            JOIN hc_ai_kb_document d ON d.id = c.document_id AND d.status = 'READY'
            WHERE c.kb_id IN
              <foreach collection="kbIds" item="kbId" open="(" separator="," close=")">
                #{kbId}
              </foreach>
              AND MATCH(c.content) AGAINST (#{query} IN NATURAL LANGUAGE MODE)
            ORDER BY MATCH(c.content) AGAINST (#{query} IN NATURAL LANGUAGE MODE) DESC
            LIMIT #{limit}
            </script>
            """)
    List<KbChunk> keywordSearch(@Param("kbIds") List<Long> kbIds,
                                @Param("query") String query,
                                @Param("limit") int limit);

    /**
     * 按对话选择的文档集合做关键词召回，与 pgvector 的 document_id 过滤保持一致。
     */
    @Select("""
            <script>
            SELECT c.id, c.document_id, c.kb_id, c.chunk_index, c.page_no,
                   c.section_title, c.content, c.embedding_id, c.token_count, c.created_at
            FROM hc_ai_kb_chunk c
            JOIN hc_ai_kb_document d ON d.id = c.document_id AND d.status = 'READY'
            WHERE c.document_id IN
              <foreach collection="documentIds" item="documentId" open="(" separator="," close=")">
                #{documentId}
              </foreach>
              AND MATCH(c.content) AGAINST (#{query} IN NATURAL LANGUAGE MODE)
            ORDER BY MATCH(c.content) AGAINST (#{query} IN NATURAL LANGUAGE MODE) DESC
            LIMIT #{limit}
            </script>
            """)
    List<KbChunk> keywordSearchByDocuments(@Param("documentIds") List<Long> documentIds,
                                           @Param("query") String query,
                                           @Param("limit") int limit);
}
