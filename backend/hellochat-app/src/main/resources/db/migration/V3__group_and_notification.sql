-- HelloChat M2：群聊 + 站内通知
CREATE TABLE hc_group (
    id              BIGINT       NOT NULL COMMENT '雪花 ID',
    conversation_id BIGINT       NOT NULL,
    name            VARCHAR(64)  NOT NULL,
    avatar_url      VARCHAR(512) NULL,
    owner_id        BIGINT       NOT NULL,
    notice          VARCHAR(512) NULL,
    created_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_conversation (conversation_id),
    KEY idx_owner (owner_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '群组';

CREATE TABLE hc_group_member (
    id         BIGINT      NOT NULL COMMENT '雪花 ID',
    group_id   BIGINT      NOT NULL,
    user_id    BIGINT      NOT NULL,
    role       VARCHAR(16) NOT NULL DEFAULT 'MEMBER' COMMENT 'OWNER / ADMIN / MEMBER',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_group_user (group_id, user_id),
    KEY idx_user (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '群成员';

CREATE TABLE hc_notification (
    id         BIGINT       NOT NULL COMMENT '雪花 ID',
    user_id    BIGINT       NOT NULL,
    type       VARCHAR(32)  NOT NULL,
    title      VARCHAR(128) NOT NULL,
    content    VARCHAR(512) NULL,
    payload    TEXT         NULL,
    read_flag  TINYINT      NOT NULL DEFAULT 0,
    created_at DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_user_read_created (user_id, read_flag, created_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '站内通知';
