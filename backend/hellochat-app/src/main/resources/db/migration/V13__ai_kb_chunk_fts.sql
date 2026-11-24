-- 知识库切片关键词检索：MySQL ngram 全文索引，用于混合检索
ALTER TABLE hc_ai_kb_chunk
    ADD FULLTEXT INDEX ft_kb_chunk_content (content) WITH PARSER ngram;
