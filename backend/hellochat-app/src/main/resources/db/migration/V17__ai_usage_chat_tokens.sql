-- 记录大模型对话的输入/输出 token；Embedding / 重排 / OCR 只有输入 token，保持 0
ALTER TABLE hc_ai_usage_daily
    ADD COLUMN output_tokens BIGINT NOT NULL DEFAULT 0 COMMENT '输出 token，仅 CHAT 使用' AFTER input_tokens;

ALTER TABLE hc_ai_usage_daily
    MODIFY COLUMN usage_type VARCHAR(16) NOT NULL COMMENT 'CHAT/EMBEDDING/RERANK/OCR';
