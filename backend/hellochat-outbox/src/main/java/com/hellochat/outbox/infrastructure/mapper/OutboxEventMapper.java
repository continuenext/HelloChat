package com.hellochat.outbox.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.outbox.domain.OutboxEvent;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface OutboxEventMapper extends BaseMapper<OutboxEvent> {

    /**
     * MySQL 8 的 SKIP LOCKED：多实例消费时各取各的事件，不重复处理。
     * 时间由 Java 传入，避免 MySQL NOW() 与 JVM 时区不一致。
     * 必须在事务中执行。
     */
    @Select("SELECT * FROM hc_outbox_event "
            + "WHERE status = 0 AND next_retry_at <= #{now} "
            + "ORDER BY id LIMIT #{limit} FOR UPDATE SKIP LOCKED")
    List<OutboxEvent> selectPendingForUpdate(@Param("limit") int limit,
                                             @Param("now") LocalDateTime now);

    @Update("UPDATE hc_outbox_event SET status = 0, updated_at = #{now} "
            + "WHERE status = 1 AND updated_at < #{cutoff}")
    int recoverStuck(@Param("cutoff") LocalDateTime cutoff,
                     @Param("now") LocalDateTime now);

    @Select("SELECT COUNT(*) FROM hc_outbox_event WHERE status = 0")
    long countPending();
}
