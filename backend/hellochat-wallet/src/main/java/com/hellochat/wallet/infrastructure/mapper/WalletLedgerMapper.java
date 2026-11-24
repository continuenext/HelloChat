package com.hellochat.wallet.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.wallet.domain.WalletLedger;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;

@Mapper
public interface WalletLedgerMapper extends BaseMapper<WalletLedger> {

    /**
     * 幂等写入：同一 idempotency_key 只落一条流水，返回 0 表示已存在。
     */
    @Insert("INSERT IGNORE INTO hc_wallet_ledger "
            + "(id, user_id, direction, amount, balance_after, biz_type, biz_id, idempotency_key, remark, created_at) "
            + "VALUES (#{id}, #{userId}, #{direction}, #{amount}, #{balanceAfter}, #{bizType}, #{bizId}, "
            + "#{idempotencyKey}, #{remark}, #{createdAt})")
    int insertIgnore(@Param("id") Long id,
                     @Param("userId") Long userId,
                     @Param("direction") String direction,
                     @Param("amount") Long amount,
                     @Param("balanceAfter") Long balanceAfter,
                     @Param("bizType") String bizType,
                     @Param("bizId") String bizId,
                     @Param("idempotencyKey") String idempotencyKey,
                     @Param("remark") String remark,
                     @Param("createdAt") LocalDateTime createdAt);
}
