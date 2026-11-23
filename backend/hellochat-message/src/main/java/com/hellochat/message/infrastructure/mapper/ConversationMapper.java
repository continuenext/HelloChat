package com.hellochat.message.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.message.domain.Conversation;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface ConversationMapper extends BaseMapper<Conversation> {

    /**
     * 会话级序列号：借助 MySQL 行锁保证并发下严格递增。
     */
    @Update("UPDATE hc_conversation SET last_seq = last_seq + 1, updated_at = CURRENT_TIMESTAMP(3) WHERE id = #{id}")
    int incrementLastSeq(@Param("id") Long id);
}
