-- 知识库文件夹：文件夹只是组织方式，权限/索引边界仍在 hc_ai_kb
CREATE TABLE hc_ai_kb_folder (
    id BIGINT NOT NULL,
    kb_id BIGINT NOT NULL,
    parent_id BIGINT NOT NULL DEFAULT 0 COMMENT '0 表示根目录',
    name VARCHAR(64) NOT NULL,
    created_by BIGINT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_kb_parent_name (kb_id, parent_id, name),
    KEY idx_kb_parent (kb_id, parent_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci
  COMMENT = '知识库文件夹';

ALTER TABLE hc_ai_kb_document
    ADD COLUMN folder_id BIGINT NULL COMMENT '所属文件夹；NULL 表示根目录' AFTER kb_id,
    ADD KEY idx_kb_folder (kb_id, folder_id);

-- AI 对话的检索范围；每个用户每个会话一条，缺省表示“个人库 + 全局公开库”
CREATE TABLE hc_ai_chat_scope (
    id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    session_id VARCHAR(64) NOT NULL,
    scope_json TEXT NOT NULL,
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_session (user_id, session_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci
  COMMENT = 'AI 对话知识库检索范围';
