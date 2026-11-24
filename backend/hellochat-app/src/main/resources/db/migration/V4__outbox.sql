-- HelloChat M3：Transactional Outbox
CREATE TABLE hc_outbox_event (
    id             BIGINT       NOT NULL AUTO_INCREMENT,
    event_type     VARCHAR(64)  NOT NULL,
    aggregate_type VARCHAR(64)  NULL,
    aggregate_id   VARCHAR(64)  NULL,
    payload        TEXT         NOT NULL,
    status         TINYINT      NOT NULL DEFAULT 0 COMMENT '0 待处理 1 处理中 2 已完成 3 失败/死信',
    retry_count    INT          NOT NULL DEFAULT 0,
    next_retry_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    created_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    processed_at   DATETIME(3)  NULL,
    PRIMARY KEY (id),
    KEY idx_status_retry (status, next_retry_at, id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '事务 Outbox 事件';
