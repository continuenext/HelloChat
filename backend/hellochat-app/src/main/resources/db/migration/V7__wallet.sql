-- HelloChat M3.5：钱包、红包资金托管与退款
CREATE TABLE hc_wallet (
    user_id    BIGINT      NOT NULL COMMENT '用户 ID',
    balance    BIGINT      NOT NULL DEFAULT 0 COMMENT '可用余额（分）',
    version    INT         NOT NULL DEFAULT 0 COMMENT '乐观锁版本号',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (user_id),
    CONSTRAINT chk_wallet_balance CHECK (balance >= 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '用户钱包';

CREATE TABLE hc_wallet_ledger (
    id              BIGINT       NOT NULL COMMENT '雪花 ID',
    user_id         BIGINT       NOT NULL,
    direction       VARCHAR(8)   NOT NULL COMMENT 'IN / OUT',
    amount          BIGINT       NOT NULL COMMENT '发生金额（分，正数）',
    balance_after   BIGINT       NOT NULL COMMENT '发生后的余额（分）',
    biz_type        VARCHAR(32)  NOT NULL COMMENT 'RECHARGE / RED_PACKET_CREATE / RED_PACKET_CLAIM / RED_PACKET_REFUND',
    biz_id          VARCHAR(64)  NOT NULL COMMENT '业务 ID',
    idempotency_key VARCHAR(128) NOT NULL COMMENT '幂等键',
    remark          VARCHAR(128) NULL,
    created_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_idempotency (idempotency_key),
    KEY idx_user_id_id (user_id, id),
    KEY idx_biz (biz_type, biz_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = '钱包流水';

ALTER TABLE hc_red_packet
    ADD COLUMN refund_amount BIGINT NOT NULL DEFAULT 0 COMMENT '已退回金额（分）' AFTER remain_count,
    ADD COLUMN refunded_at DATETIME(3) NULL COMMENT '退回时间' AFTER refund_amount,
    ADD COLUMN funded TINYINT NOT NULL DEFAULT 0 COMMENT '1=已从钱包扣款；历史数据=0' AFTER status;
