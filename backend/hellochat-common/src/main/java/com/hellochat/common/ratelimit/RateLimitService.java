package com.hellochat.common.ratelimit;

import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

/**
 * 基于 Redis ZSET 的滑动窗口限流。
 * 设计取舍：Redis 不可用时 fail-open（放行并告警），优先保证可用性；
 * 安全敏感接口可改为 fail-closed。
 */
@Component
public class RateLimitService {

    private static final Logger log = LoggerFactory.getLogger(RateLimitService.class);

    private static final String LUA = """
            local key = KEYS[1]
            local now = tonumber(ARGV[1])
            local window = tonumber(ARGV[2])
            local limit = tonumber(ARGV[3])
            local member = ARGV[4]
            redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
            local count = redis.call('ZCARD', key)
            if count < limit then
                redis.call('ZADD', key, now, member)
                redis.call('PEXPIRE', key, window)
                return 1
            end
            return 0
            """;

    private final StringRedisTemplate redisTemplate;
    private final MeterRegistry meterRegistry;
    private final DefaultRedisScript<Long> script;

    public RateLimitService(StringRedisTemplate redisTemplate, MeterRegistry meterRegistry) {
        this.redisTemplate = redisTemplate;
        this.meterRegistry = meterRegistry;
        this.script = new DefaultRedisScript<>(LUA, Long.class);
    }

    public void check(String key, int limit, Duration window) {
        long now = System.currentTimeMillis();
        String member = now + ":" + UUID.randomUUID().toString().replace("-", "");
        try {
            Long allowed = redisTemplate.execute(
                    script,
                    List.of(key),
                    String.valueOf(now),
                    String.valueOf(window.toMillis()),
                    String.valueOf(limit),
                    member
            );
            if (allowed != null && allowed == 0L) {
                meterRegistry.counter("hellochat.ratelimit.rejected").increment();
                throw new BizException(ErrorCode.TOO_MANY_REQUESTS);
            }
        } catch (BizException ex) {
            throw ex;
        } catch (Exception ex) {
            // Redis 故障：fail-open，保证主链路可用
            meterRegistry.counter("hellochat.ratelimit.failopen").increment();
            log.warn("rate limit check failed, fail-open: key={}, error={}", key, ex.getMessage());
        }
    }
}
