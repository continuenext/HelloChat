-- HelloChat M1：联系人 + 单聊消息
CREATE TABLE hc_friend_request (
    id           BIGINT      NOT NULL COMMENT '雪花 ID',
    from_user_id BIGINT      NOT NULL,
    to_user_id   BIGINT      NOT NULL,
    message      VARCHAR(64) NULL,
    status       TINYINT     NOT NULL DEFAULT 0 COMMENT '0 待处理 1 已接受 2 已拒绝',
    created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_to_status (to_user_id, status),
    KEY idx_from_status (from_user_id, status)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '好友申请';

CREATE TABLE hc_friend (
    id         BIGINT      NOT NULL COMMENT '雪花 ID',
    user_id    BIGINT      NOT NULL,
    friend_id  BIGINT      NOT NULL,
    remark     VARCHAR(32) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_friend (user_id, friend_id),
    KEY idx_user (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '好友关系';

CREATE TABLE hc_blacklist (
    id              BIGINT      NOT NULL COMMENT '雪花 ID',
    user_id         BIGINT      NOT NULL,
    blocked_user_id BIGINT      NOT NULL,
    created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_blocked (user_id, blocked_user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '黑名单';

CREATE TABLE hc_conversation (
    id         BIGINT      NOT NULL COMMENT '雪花 ID',
    type       VARCHAR(16) NOT NULL COMMENT 'SINGLE / GROUP',
    biz_key    VARCHAR(80) NULL COMMENT '业务唯一键，单聊为 S:min:max',
    name       VARCHAR(64) NULL,
    owner_id   BIGINT      NULL,
    last_seq   BIGINT      NOT NULL DEFAULT 0 COMMENT '会话内最新序列号',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_biz_key (biz_key),
    KEY idx_updated (updated_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '会话';

CREATE TABLE hc_conversation_member (
    id              BIGINT      NOT NULL COMMENT '雪花 ID',
    conversation_id BIGINT      NOT NULL,
    user_id         BIGINT      NOT NULL,
    last_read_seq   BIGINT      NOT NULL DEFAULT 0,
    created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_conv_user (conversation_id, user_id),
    KEY idx_user (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '会话成员';

CREATE TABLE hc_message (
    id              BIGINT      NOT NULL COMMENT '雪花 ID',
    conversation_id BIGINT      NOT NULL,
    seq             BIGINT      NOT NULL COMMENT '会话内严格递增序列号',
    sender_id       BIGINT      NOT NULL,
    client_msg_id   VARCHAR(64) NOT NULL COMMENT '客户端幂等 ID',
    type            VARCHAR(16) NOT NULL COMMENT 'TEXT / IMAGE / FILE',
    content         TEXT        NOT NULL,
    status          TINYINT     NOT NULL DEFAULT 0,
    created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_conv_seq (conversation_id, seq),
    UNIQUE KEY uk_sender_client (sender_id, client_msg_id),
    KEY idx_conv_id (conversation_id, id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '消息';
