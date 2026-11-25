-- 聊天附件索引：下载时按 objectKey 反查会话并校验成员身份。
-- 新消息在发送事务内写入；这里为升级前的 IMAGE / FILE 消息补索引。
CREATE TABLE hc_message_attachment (
    id BIGINT NOT NULL AUTO_INCREMENT,
    message_id BIGINT NOT NULL,
    conversation_id BIGINT NOT NULL,
    object_key VARCHAR(512) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_message_object (message_id, object_key),
    KEY idx_object_key (object_key),
    KEY idx_conversation (conversation_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci
  COMMENT = '消息附件与会话索引，用于文件下载鉴权';

INSERT IGNORE INTO hc_message_attachment (message_id, conversation_id, object_key, created_at)
SELECT m.id,
       m.conversation_id,
       JSON_UNQUOTE(JSON_EXTRACT(m.content, '$.objectKey')),
       m.created_at
FROM hc_message m
WHERE m.type IN ('IMAGE', 'FILE')
  AND JSON_VALID(m.content)
  AND JSON_UNQUOTE(JSON_EXTRACT(m.content, '$.objectKey')) LIKE 'chat/%';
