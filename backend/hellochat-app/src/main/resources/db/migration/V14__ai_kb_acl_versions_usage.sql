-- RAG 产品化第二批：知识库范围/群/ACL、文档版本、Embedding 用量
ALTER TABLE hc_ai_kb
    ADD COLUMN scope VARCHAR(16) NOT NULL DEFAULT 'GLOBAL' COMMENT 'GLOBAL/PERSONAL/GROUP' AFTER visibility,
    ADD COLUMN group_id BIGINT NULL COMMENT 'GROUP 知识库对应群' AFTER owner_id,
    ADD KEY idx_scope_group (scope, group_id);

CREATE TABLE hc_ai_kb_acl (
    id BIGINT NOT NULL,
    kb_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    permission VARCHAR(16) NOT NULL COMMENT 'READ/WRITE/MANAGE',
    created_by BIGINT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_kb_user (kb_id, user_id),
    KEY idx_user (user_id)
);

CREATE TABLE hc_ai_kb_document_version (
    id BIGINT NOT NULL,
    document_id BIGINT NOT NULL,
    kb_id BIGINT NOT NULL,
    version INT NOT NULL,
    title VARCHAR(200) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    source_type VARCHAR(16) NOT NULL,
    object_key VARCHAR(512) NOT NULL,
    mime_type VARCHAR(128) NOT NULL,
    size_bytes BIGINT NOT NULL,
    content_hash VARCHAR(64) NOT NULL,
    status VARCHAR(16) NOT NULL,
    error_message VARCHAR(512) NULL,
    chunk_count INT NOT NULL DEFAULT 0,
    created_by BIGINT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_document_version (document_id, version),
    KEY idx_kb_created (kb_id, created_at)
);

CREATE TABLE hc_ai_usage_daily (
    usage_date DATE NOT NULL,
    usage_type VARCHAR(16) NOT NULL COMMENT 'EMBEDDING/RERANK/OCR',
    model VARCHAR(64) NOT NULL,
    request_count BIGINT NOT NULL DEFAULT 0,
    input_tokens BIGINT NOT NULL DEFAULT 0,
    cost_micros BIGINT NOT NULL DEFAULT 0 COMMENT '单位：1e-6 元',
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (usage_date, usage_type, model)
);

-- 为升级前已存在的文档补一条当前版本快照，保证版本历史从 V14 起连续
INSERT INTO hc_ai_kb_document_version
    (id, document_id, kb_id, version, title, file_name, source_type, object_key,
     mime_type, size_bytes, content_hash, status, error_message, chunk_count, created_by, created_at)
SELECT UUID_SHORT(), d.id, d.kb_id, d.version, d.title, d.file_name, d.source_type, d.object_key,
       d.mime_type, d.size_bytes, d.content_hash, d.status, d.error_message, d.chunk_count,
       d.created_by, d.created_at
FROM hc_ai_kb_document d
WHERE d.status <> 'DELETED';
