package com.hellochat.redpacket.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.redpacket.domain.RedPacket;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface RedPacketMapper extends BaseMapper<RedPacket> {

    @Update("UPDATE hc_red_packet SET remain_count = remain_count - 1, "
            + "remain_amount = remain_amount - #{amount}, updated_at = NOW(3) "
            + "WHERE id = #{packetId} AND remain_count > 0")
    int decrement(@Param("packetId") Long packetId, @Param("amount") Long amount);

    @Update("UPDATE hc_red_packet SET status = 'EMPTY', updated_at = NOW(3) "
            + "WHERE id = #{packetId} AND status = 'ACTIVE' AND remain_count <= 0")
    int markEmptyIfDone(@Param("packetId") Long packetId);

    @Update("UPDATE hc_red_packet SET status = 'EXPIRED', updated_at = NOW(3) "
            + "WHERE id = #{packetId} AND status = 'ACTIVE'")
    int markExpired(@Param("packetId") Long packetId);
}
