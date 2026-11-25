-- 会话隐藏、服务端消息删除、消息收藏、好友标签/星标、群上限、在线状态、朋友圈部分可见与审核
ALTER TABLE hc_conversation_member
    ADD COLUMN deleted_at DATETIME(3) NULL COMMENT '用户删除会话时间；新消息会恢复' AFTER last_read_seq,
    ADD KEY idx_user_deleted (user_id, deleted_at);

CREATE TABLE hc_message_user_delete (
    id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    conversation_id BIGINT NOT NULL,
    message_id BIGINT NOT NULL,
    seq BIGINT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_message (user_id, message_id),
    KEY idx_user_conv (user_id, conversation_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '用户按账号删除的消息（多端同步）';

CREATE TABLE hc_message_favorite (
    id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    conversation_id BIGINT NOT NULL,
    message_id BIGINT NOT NULL,
    message_type VARCHAR(16) NOT NULL,
    content MEDIUMTEXT NULL,
    extra TEXT NULL,
    sender_id BIGINT NOT NULL,
    sender_name VARCHAR(64) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_message (user_id, message_id),
    KEY idx_user_created (user_id, created_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '消息收藏快照';

ALTER TABLE hc_friend
    ADD COLUMN starred TINYINT NOT NULL DEFAULT 0 COMMENT '星标好友' AFTER remark;

CREATE TABLE hc_friend_tag (
    id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    name VARCHAR(32) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_name (user_id, name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '好友分组/标签';

CREATE TABLE hc_friend_tag_link (
    id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    friend_id BIGINT NOT NULL,
    tag_id BIGINT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_friend_tag (user_id, friend_id, tag_id),
    KEY idx_user_friend (user_id, friend_id),
    KEY idx_tag (tag_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '好友与标签关系';

ALTER TABLE hc_group
    ADD COLUMN max_members INT NOT NULL DEFAULT 100 COMMENT '群成员上限' AFTER mute_all;

ALTER TABLE hc_user
    ADD COLUMN presence_mode VARCHAR(16) NOT NULL DEFAULT 'ONLINE' COMMENT 'ONLINE/BUSY' AFTER platform_role;

ALTER TABLE hc_moment
    ADD COLUMN visible_user_ids TEXT NULL COMMENT '部分可见用户 ID JSON 数组' AFTER images,
    ADD FULLTEXT INDEX ft_moment_content (content) WITH PARSER ngram;

ALTER TABLE hc_moment_report
    ADD COLUMN handled_by BIGINT NULL AFTER status,
    ADD COLUMN handled_at DATETIME(3) NULL AFTER handled_by,
    ADD COLUMN action VARCHAR(16) NULL AFTER handled_at;
