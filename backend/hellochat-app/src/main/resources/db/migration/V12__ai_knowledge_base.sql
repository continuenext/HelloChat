-- AI 知识库产品化：管理员、知识库、文档、切片、异步入库任务
ALTER TABLE hc_user
    ADD COLUMN platform_role VARCHAR(16) NOT NULL DEFAULT 'USER' COMMENT 'USER/ADMIN' AFTER status;

CREATE TABLE hc_ai_kb (
    id BIGINT NOT NULL,
    name VARCHAR(64) NOT NULL,
    description VARCHAR(512) NULL,
    owner_id BIGINT NOT NULL,
    visibility VARCHAR(16) NOT NULL DEFAULT 'PUBLIC' COMMENT 'PUBLIC/PRIVATE',
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' COMMENT 'ACTIVE/DELETED',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_owner_name (owner_id, name),
    KEY idx_visibility_status (visibility, status)
);

CREATE TABLE hc_ai_kb_document (
    id BIGINT NOT NULL,
    kb_id BIGINT NOT NULL,
    title VARCHAR(200) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    source_type VARCHAR(16) NOT NULL COMMENT 'PDF/DOCX/MD/TXT',
    object_key VARCHAR(512) NOT NULL,
    mime_type VARCHAR(128) NOT NULL,
    size_bytes BIGINT NOT NULL,
    content_hash VARCHAR(64) NOT NULL,
    version INT NOT NULL DEFAULT 1,
    status VARCHAR(16) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING/PROCESSING/READY/FAILED/DELETED',
    error_message VARCHAR(512) NULL,
    chunk_count INT NOT NULL DEFAULT 0,
    created_by BIGINT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_kb_status (kb_id, status),
    KEY idx_kb_hash (kb_id, content_hash)
);

CREATE TABLE hc_ai_kb_chunk (
    id BIGINT NOT NULL,
    document_id BIGINT NOT NULL,
    kb_id BIGINT NOT NULL,
    chunk_index INT NOT NULL,
    page_no INT NULL,
    section_title VARCHAR(255) NULL,
    content TEXT NOT NULL,
    embedding_id VARCHAR(64) NOT NULL,
    token_count INT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_document_chunk (document_id, chunk_index),
    KEY idx_kb (kb_id)
);

CREATE TABLE hc_ai_kb_job (
    id BIGINT NOT NULL,
    document_id BIGINT NOT NULL,
    type VARCHAR(16) NOT NULL COMMENT 'INGEST/REINDEX',
    status TINYINT NOT NULL DEFAULT 0 COMMENT '0待处理 1处理中 2成功 3失败',
    attempts INT NOT NULL DEFAULT 0,
    next_retry_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    error_message VARCHAR(512) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_status_retry (status, next_retry_at)
);
