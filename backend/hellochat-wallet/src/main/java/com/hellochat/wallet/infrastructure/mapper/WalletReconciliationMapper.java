package com.hellochat.wallet.infrastructure.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface WalletReconciliationMapper {

    @Select("SELECT w.user_id FROM hc_wallet w "
            + "LEFT JOIN hc_wallet_ledger l ON l.user_id = w.user_id "
            + "GROUP BY w.user_id, w.balance "
            + "HAVING w.balance <> COALESCE(SUM(CASE WHEN l.direction = 'IN' THEN l.amount ELSE -l.amount END), 0) "
            + "LIMIT 20")
    List<Long> findBalanceMismatchUserIds();

    @Select("SELECT p.id FROM hc_red_packet p "
            + "LEFT JOIN hc_red_packet_record r ON r.packet_id = p.id "
            + "WHERE p.funded = 1 "
            + "GROUP BY p.id, p.total_amount, p.remain_amount, p.refund_amount "
            + "HAVING p.total_amount <> COALESCE(SUM(r.amount), 0) + p.remain_amount + p.refund_amount "
            + "LIMIT 20")
    List<Long> findPacketMismatchIds();

    /**
     * funded 红包的领取记录必须最终对应一条钱包入账流水；Outbox 未消费时属于暂时状态。
     */
    @Select("SELECT COUNT(*) FROM hc_red_packet_record r "
            + "JOIN hc_red_packet p ON p.id = r.packet_id AND p.funded = 1 "
            + "LEFT JOIN hc_wallet_ledger l "
            + "ON l.idempotency_key = CONCAT('RP_CLAIM:', r.packet_id, ':', r.user_id) "
            + "WHERE l.id IS NULL")
    long countUncreditedClaims();
}
