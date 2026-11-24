-- HelloChat M3：朋友圈
CREATE TABLE hc_moment (
    id         BIGINT        NOT NULL COMMENT '雪花 ID',
    user_id    BIGINT        NOT NULL,
    content    VARCHAR(2000) NOT NULL,
    images     TEXT          NULL COMMENT '图片 URL JSON 数组',
    visibility VARCHAR(16)   NOT NULL DEFAULT 'FRIENDS' COMMENT 'PUBLIC / FRIENDS / PRIVATE',
    deleted    TINYINT       NOT NULL DEFAULT 0,
    created_at DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_user_created (user_id, created_at),
    KEY idx_created (created_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '朋友圈动态';

CREATE TABLE hc_moment_like (
    id         BIGINT      NOT NULL COMMENT '雪花 ID',
    moment_id  BIGINT      NOT NULL,
    user_id    BIGINT      NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_moment_user (moment_id, user_id),
    KEY idx_user (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '朋友圈点赞';

CREATE TABLE hc_moment_comment (
    id              BIGINT       NOT NULL COMMENT '雪花 ID',
    moment_id       BIGINT       NOT NULL,
    user_id         BIGINT       NOT NULL,
    content         VARCHAR(500) NOT NULL,
    reply_to_user_id BIGINT      NULL,
    created_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_moment_created (moment_id, created_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '朋友圈评论';
