-- HelloChat M3：红包
CREATE TABLE hc_red_packet (
    id                BIGINT       NOT NULL COMMENT '雪花 ID',
    conversation_id   BIGINT       NOT NULL,
    sender_id         BIGINT       NOT NULL,
    client_request_id VARCHAR(64)  NOT NULL COMMENT '发送方幂等 ID',
    type              VARCHAR(16)  NOT NULL COMMENT 'LUCKY / NORMAL',
    total_amount      BIGINT       NOT NULL COMMENT '总金额（分）',
    total_count       INT          NOT NULL,
    remain_amount     BIGINT       NOT NULL COMMENT '剩余金额（分）',
    remain_count      INT          NOT NULL COMMENT '剩余个数',
    blessing          VARCHAR(64)  NOT NULL,
    split_plan        TEXT         NOT NULL COMMENT '预生成的金额拆分 JSON（分）',
    status            VARCHAR(16)  NOT NULL COMMENT 'ACTIVE / EMPTY / EXPIRED',
    expire_at         DATETIME(3)  NOT NULL,
    created_at        DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at        DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_sender_request (sender_id, client_request_id),
    KEY idx_conversation (conversation_id, created_at),
    KEY idx_status_expire (status, expire_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '红包';

CREATE TABLE hc_red_packet_record (
    id         BIGINT      NOT NULL COMMENT '雪花 ID',
    packet_id  BIGINT      NOT NULL,
    user_id    BIGINT      NOT NULL,
    amount     BIGINT      NOT NULL COMMENT '领取金额（分）',
    claimed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_packet_user (packet_id, user_id),
    KEY idx_packet (packet_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '红包领取记录';
