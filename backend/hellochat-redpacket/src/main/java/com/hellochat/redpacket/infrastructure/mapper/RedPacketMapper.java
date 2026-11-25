package com.hellochat.redpacket.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.redpacket.domain.RedPacket;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface RedPacketMapper extends BaseMapper<RedPacket> {

    @Select("SELECT * FROM hc_red_packet WHERE id = #{id} FOR UPDATE")
    RedPacket selectByIdForUpdate(@Param("id") Long id);

    @Select("SELECT id FROM hc_red_packet WHERE status = 'ACTIVE' AND expire_at < #{now} "
            + "ORDER BY id LIMIT 100")
    List<Long> selectExpiredIds(@Param("now") LocalDateTime now);

    @Update("UPDATE hc_red_packet SET remain_count = remain_count - 1, "
            + "remain_amount = remain_amount - #{amount}, updated_at = NOW(3) "
            + "WHERE id = #{packetId} AND status = 'ACTIVE' "
            + "AND remain_count > 0 AND remain_amount >= #{amount}")
    int decrement(@Param("packetId") Long packetId, @Param("amount") Long amount);

    @Update("UPDATE hc_red_packet SET status = 'EMPTY', updated_at = NOW(3) "
            + "WHERE id = #{packetId} AND status = 'ACTIVE' AND remain_count <= 0")
    int markEmptyIfDone(@Param("packetId") Long packetId);

    /**
     * 终态 CAS：只有仍处于 ACTIVE 的过期红包才能写成 EXPIRED，
     * 防止并发退款或重复扫描覆盖已结束状态。
     */
    @Update("UPDATE hc_red_packet SET status = 'EXPIRED', remain_amount = 0, remain_count = 0, "
            + "refund_amount = #{refund}, refunded_at = #{now}, updated_at = #{now} "
            + "WHERE id = #{packetId} AND status = 'ACTIVE' AND expire_at < #{now}")
    int markExpired(@Param("packetId") Long packetId,
                    @Param("refund") Long refund,
                    @Param("now") LocalDateTime now);
}
