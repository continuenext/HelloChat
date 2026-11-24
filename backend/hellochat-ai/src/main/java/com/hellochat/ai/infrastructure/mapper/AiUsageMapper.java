package com.hellochat.ai.infrastructure.mapper;

import com.hellochat.ai.domain.AiUsageDaily;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.time.LocalDate;
import java.util.List;

@Mapper
public interface AiUsageMapper {

    @Insert("""
            INSERT INTO hc_ai_usage_daily
                (usage_date, usage_type, model, request_count, input_tokens, cost_micros)
            VALUES (#{date}, #{type}, #{model}, 1, #{tokens}, #{costMicros})
            ON DUPLICATE KEY UPDATE
                request_count = request_count + 1,
                input_tokens = input_tokens + #{tokens},
                cost_micros = cost_micros + #{costMicros}
            """)
    int add(@Param("date") LocalDate date,
            @Param("type") String type,
            @Param("model") String model,
            @Param("tokens") long tokens,
            @Param("costMicros") long costMicros);

    @Select("""
            SELECT usage_date, usage_type, model, request_count, input_tokens, cost_micros
            FROM hc_ai_usage_daily
            WHERE usage_date >= #{start}
            ORDER BY usage_date DESC, usage_type, model
            """)
    List<AiUsageDaily> since(@Param("start") LocalDate start);
}
