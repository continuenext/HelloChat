-- AI 消息幂等：同一个会话里，客户端请求 ID + 角色唯一
ALTER TABLE hc_ai_message
    ADD COLUMN client_request_id VARCHAR(64) NULL COMMENT '客户端请求 ID，用于重试去重' AFTER role,
    ADD UNIQUE KEY uk_conversation_request_role
        (conversation_id, client_request_id, role);
