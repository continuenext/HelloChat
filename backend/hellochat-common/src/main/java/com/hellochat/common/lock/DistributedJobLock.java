package com.hellochat.common.lock;

import io.micrometer.core.instrument.Counter;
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
 * 轻量分布式定时任务锁。
 *
 * <p>只用于“同一时刻最多一个实例扫描”的幂等后台任务，不用于需要 fencing token 的强一致业务锁。
 * Redis 故障时 fail-open：任务照常执行，依赖 DB 行锁/幂等键保证正确性，优先保证任务不中断。</p>
 */
@Component
public class DistributedJobLock {

    private static final Logger log = LoggerFactory.getLogger(DistributedJobLock.class);
    private static final String KEY_PREFIX = "job:lock:";
    private static final String UNLOCK_LUA = """
            if redis.call('get', KEYS[1]) == ARGV[1] then
                return redis.call('del', KEYS[1])
            end
            return 0
            """;

    private final StringRedisTemplate redisTemplate;
    private final Counter failOpenCounter;
    private final DefaultRedisScript<Long> unlockScript;

    public DistributedJobLock(StringRedisTemplate redisTemplate, MeterRegistry meterRegistry) {
        this.redisTemplate = redisTemplate;
        this.failOpenCounter = Counter.builder("hellochat.job.lock.failopen")
                .register(meterRegistry);
        this.unlockScript = new DefaultRedisScript<>(UNLOCK_LUA, Long.class);
    }

    /**
     * 尝试获取锁并执行任务；未抢到锁返回 false，Redis 异常时 fail-open 执行并返回 true。
     */
    public boolean run(String name, Duration ttl, Runnable task) {
        String key = KEY_PREFIX + name;
        String token = UUID.randomUUID().toString();
        boolean locked;
        try {
            locked = Boolean.TRUE.equals(
                    redisTemplate.opsForValue().setIfAbsent(key, token, ttl));
        } catch (Exception ex) {
            failOpenCounter.increment();
            log.warn("job lock unavailable, fail-open: name={}, error={}", name, ex.getMessage());
            task.run();
            return true;
        }
        if (!locked) {
            log.debug("job lock busy, skip: name={}", name);
            return false;
        }
        try {
            task.run();
            return true;
        } finally {
            try {
                redisTemplate.execute(unlockScript, List.of(key), token);
            } catch (Exception ex) {
                log.warn("job unlock failed, wait TTL: name={}, error={}", name, ex.getMessage());
            }
        }
    }
}
