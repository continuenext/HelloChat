package com.hellochat.ai.application;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

/**
 * 同一 AI 会话同一时间只允许一个生成请求，避免多标签页/多设备并发写入。
 * Redis 故障时 fail-open（可用性优先），消息唯一键仍是最终保护。
 */
@Component
public class AiConversationLock {

    private static final Logger log = LoggerFactory.getLogger(AiConversationLock.class);
    private static final String PREFIX = "ai:conv:lock:";
    private static final Duration TTL = Duration.ofSeconds(180);
    private static final String UNLOCK_LUA = """
            if redis.call('get', KEYS[1]) == ARGV[1] then
                return redis.call('del', KEYS[1])
            end
            return 0
            """;

    private final StringRedisTemplate redisTemplate;
    private final DefaultRedisScript<Long> unlockScript;

    public AiConversationLock(StringRedisTemplate redisTemplate) {
        this.redisTemplate = redisTemplate;
        this.unlockScript = new DefaultRedisScript<>(UNLOCK_LUA, Long.class);
    }

    /**
     * @return 锁 token；null 表示该会话已有生成中的请求
     */
    public String tryLock(Long conversationId) {
        String token = UUID.randomUUID().toString().replace("-", "");
        try {
            Boolean acquired = redisTemplate.opsForValue()
                    .setIfAbsent(PREFIX + conversationId, token, TTL);
            if (Boolean.TRUE.equals(acquired)) {
                return token;
            }
            return null;
        } catch (Exception ex) {
            log.warn("AI conversation lock unavailable, fail-open: conversationId={}, error={}",
                    conversationId, ex.getMessage());
            // Redis 故障时返回 token，但不会真正写锁；unlock 会安全地 no-op
            return token;
        }
    }

    public void unlock(Long conversationId, String token) {
        if (token == null) {
            return;
        }
        try {
            redisTemplate.execute(unlockScript, List.of(PREFIX + conversationId), token);
        } catch (Exception ex) {
            log.warn("AI conversation unlock failed: conversationId={}, error={}",
                    conversationId, ex.getMessage());
        }
    }
}
