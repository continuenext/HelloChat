-- 朋友圈举报
CREATE TABLE hc_moment_report (
    id          BIGINT       NOT NULL COMMENT '雪花 ID',
    moment_id   BIGINT       NOT NULL,
    reporter_id BIGINT       NOT NULL,
    reason      VARCHAR(200) NOT NULL,
    status      TINYINT      NOT NULL DEFAULT 0 COMMENT '0 待处理 1 已处理',
    created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_moment_reporter (moment_id, reporter_id),
    KEY idx_status_created (status, created_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '朋友圈举报';
