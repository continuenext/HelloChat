package com.hellochat.auth.infrastructure.redis;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;

/**
 * 绝对会话注册表：登录时写入，之后无论刷新多少次，都不能超过 absoluteSessionSeconds。
 * 登出时删除，使仍持有的 refresh token 也无法继续刷新。
 */
@Component
public class SessionRegistry {

    private static final Logger log = LoggerFactory.getLogger(SessionRegistry.class);
    private static final String PREFIX = "auth:session:start:";

    private final StringRedisTemplate redisTemplate;
    private final long absoluteSessionSeconds;

    public SessionRegistry(StringRedisTemplate redisTemplate,
                           @Value("${app.jwt.absolute-session-seconds:604800}")
                           long absoluteSessionSeconds) {
        this.redisTemplate = redisTemplate;
        this.absoluteSessionSeconds = absoluteSessionSeconds;
    }

    public void start(Long userId) {
        try {
            redisTemplate.opsForValue().set(
                    PREFIX + userId,
                    String.valueOf(Instant.now().getEpochSecond()),
                    Duration.ofSeconds(absoluteSessionSeconds));
        } catch (Exception ex) {
            // Redis 故障不阻塞登录；刷新时会 fail-open，优先保证可用性
            log.warn("session registry start failed: userId={}, error={}", userId, ex.getMessage());
        }
    }

    public boolean isActive(Long userId) {
        try {
            return Boolean.TRUE.equals(redisTemplate.hasKey(PREFIX + userId));
        } catch (Exception ex) {
            log.warn("session registry check failed, fail-open: userId={}, error={}",
                    userId, ex.getMessage());
            return true;
        }
    }

    public void clear(Long userId) {
        try {
            redisTemplate.delete(PREFIX + userId);
        } catch (Exception ex) {
            log.warn("session registry clear failed: userId={}, error={}", userId, ex.getMessage());
        }
    }
}
