package com.hellochat.redpacket.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.redpacket.domain.RedPacketRecord;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;

@Mapper
public interface RedPacketRecordMapper extends BaseMapper<RedPacketRecord> {

    /**
     * 幂等写入：已存在 (packet_id,user_id) 时返回 0，不重复扣减库存。
     */
    @Insert("INSERT IGNORE INTO hc_red_packet_record (id, packet_id, user_id, amount, claimed_at) "
            + "VALUES (#{id}, #{packetId}, #{userId}, #{amount}, #{claimedAt})")
    int insertIgnore(@Param("id") Long id,
                     @Param("packetId") Long packetId,
                     @Param("userId") Long userId,
                     @Param("amount") Long amount,
                     @Param("claimedAt") LocalDateTime claimedAt);
}
