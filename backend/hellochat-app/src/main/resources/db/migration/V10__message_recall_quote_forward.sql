-- 消息扩展：引用/转发/@ 元数据、撤回状态
ALTER TABLE hc_message
    ADD COLUMN extra TEXT NULL COMMENT 'JSON：引用快照、转发来源、@成员' AFTER content,
    ADD COLUMN quote_message_id BIGINT NULL COMMENT '引用消息 ID' AFTER extra,
    ADD COLUMN recalled_at DATETIME(3) NULL COMMENT '撤回时间' AFTER status,
    ADD COLUMN recalled_by BIGINT NULL COMMENT '撤回操作人' AFTER recalled_at,
    ADD KEY idx_conv_quote (conversation_id, quote_message_id);
