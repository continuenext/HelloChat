-- HelloChat M1 初始化：用户、认证、设备
CREATE TABLE hc_user (
    id          BIGINT       NOT NULL COMMENT '雪花 ID',
    username    VARCHAR(32)  NOT NULL COMMENT '登录名',
    nickname    VARCHAR(32)  NOT NULL COMMENT '昵称',
    avatar_url  VARCHAR(512) NULL COMMENT '头像 URL',
    signature   VARCHAR(255) NULL COMMENT '个性签名',
    status      TINYINT      NOT NULL DEFAULT 0 COMMENT '0 正常 1 禁用',
    created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    deleted     TINYINT      NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uk_username (username)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '用户';

CREATE TABLE hc_user_auth (
    id            BIGINT       NOT NULL COMMENT '雪花 ID',
    user_id       BIGINT       NOT NULL,
    password_hash VARCHAR(100) NOT NULL COMMENT 'BCrypt 哈希',
    email         VARCHAR(128) NULL,
    phone         VARCHAR(32)  NULL,
    created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_id (user_id),
    KEY idx_email (email),
    KEY idx_phone (phone)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '用户认证信息';

CREATE TABLE hc_user_device (
    id             BIGINT       NOT NULL COMMENT '雪花 ID',
    user_id        BIGINT       NOT NULL,
    device_id      VARCHAR(64)  NOT NULL COMMENT '客户端设备标识',
    platform       VARCHAR(16)  NOT NULL COMMENT 'WEB / IOS / ANDROID / HARMONY',
    push_token     VARCHAR(255) NULL COMMENT '推送令牌（预留）',
    last_active_at DATETIME(3)  NULL,
    created_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_user_device (user_id, device_id),
    KEY idx_last_active (last_active_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '用户设备（多端与推送预留）';
