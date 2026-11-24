-- 群聊补全：入群审批、邀请链接、全员/单人禁言
ALTER TABLE hc_group
    ADD COLUMN join_mode VARCHAR(16) NOT NULL DEFAULT 'FREE' COMMENT 'FREE/APPROVAL' AFTER notice,
    ADD COLUMN mute_all TINYINT NOT NULL DEFAULT 0 COMMENT '全员禁言' AFTER join_mode;

ALTER TABLE hc_group_member
    ADD COLUMN mute_until DATETIME(3) NULL COMMENT '单人禁言到期时间' AFTER role;

-- 会话侧反规范化，消息热路径无需跨模块查询群表
ALTER TABLE hc_conversation
    ADD COLUMN mute_all TINYINT NOT NULL DEFAULT 0 COMMENT '全员禁言' AFTER last_seq;

ALTER TABLE hc_conversation_member
    ADD COLUMN role VARCHAR(16) NOT NULL DEFAULT 'MEMBER' COMMENT '群角色；单聊固定 MEMBER' AFTER last_read_seq,
    ADD COLUMN mute_until DATETIME(3) NULL COMMENT '单人禁言到期时间' AFTER role;

UPDATE hc_conversation_member cm
JOIN hc_conversation c ON c.id = cm.conversation_id AND c.type = 'GROUP'
JOIN hc_group g ON g.conversation_id = c.id
JOIN hc_group_member gm ON gm.group_id = g.id AND gm.user_id = cm.user_id
SET cm.role = gm.role,
    cm.mute_until = gm.mute_until;

CREATE TABLE hc_group_join_request (
    id BIGINT NOT NULL,
    group_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    inviter_id BIGINT NULL,
    source VARCHAR(16) NOT NULL DEFAULT 'LINK' COMMENT 'LINK/QR/SEARCH',
    message VARCHAR(128) NULL,
    status TINYINT NOT NULL DEFAULT 0 COMMENT '0待审 1通过 2拒绝',
    reviewed_by BIGINT NULL,
    reviewed_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_group_user (group_id, user_id),
    KEY idx_group_status (group_id, status),
    KEY idx_user_status (user_id, status)
);

CREATE TABLE hc_group_invite (
    id BIGINT NOT NULL,
    group_id BIGINT NOT NULL,
    code VARCHAR(32) NOT NULL,
    created_by BIGINT NOT NULL,
    expire_at DATETIME(3) NULL,
    max_uses INT NULL,
    used_count INT NOT NULL DEFAULT 0,
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' COMMENT 'ACTIVE/REVOKED',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_code (code),
    KEY idx_group_status (group_id, status)
);
