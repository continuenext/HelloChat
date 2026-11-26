package com.hellochat.ai.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.ai.domain.KbIngestJob;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;

@Mapper
public interface KbIngestJobMapper extends BaseMapper<KbIngestJob> {

    @Select("""
            SELECT * FROM hc_ai_kb_job
            WHERE status = 0 AND next_retry_at <= #{now}
            ORDER BY id
            LIMIT 1
            """)
    KbIngestJob selectNextPending(@Param("now") LocalDateTime now);

    @Update("""
            UPDATE hc_ai_kb_job
            SET status = 1, attempts = attempts + 1, updated_at = #{now}
            WHERE id = #{id} AND status = 0
            """)
    int claim(@Param("id") Long id, @Param("now") LocalDateTime now);

    @Update("""
            UPDATE hc_ai_kb_job
            SET updated_at = #{now}
            WHERE id = #{id} AND status = 1
            """)
    int heartbeat(@Param("id") Long id, @Param("now") LocalDateTime now);

    @Update("""
            UPDATE hc_ai_kb_job
            SET status = 0, next_retry_at = #{now}, updated_at = #{now}
            WHERE status = 1 AND updated_at < #{before}
            """)
    int recoverStuck(@Param("now") LocalDateTime now,
                     @Param("before") LocalDateTime before);
}
