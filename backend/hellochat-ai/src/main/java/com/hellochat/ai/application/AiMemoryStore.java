package com.hellochat.ai.application;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.ai.api.dto.AiChatTurn;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

@Service
public class AiMemoryStore {

    private static final Logger log = LoggerFactory.getLogger(AiMemoryStore.class);
    private static final int MAX_TURNS = 40;

    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;
    private final Duration ttl;

    public AiMemoryStore(StringRedisTemplate redisTemplate,
                         ObjectMapper objectMapper,
                         @Value("${app.ai.memory-ttl-seconds:604800}") long ttlSeconds) {
        this.redisTemplate = redisTemplate;
        this.objectMapper = objectMapper;
        this.ttl = Duration.ofSeconds(ttlSeconds);
    }

    public void append(Long userId, String sessionId, String role, String content) {
        try {
            String key = key(userId, sessionId);
            AiChatTurn turn = new AiChatTurn(role, content, LocalDateTime.now().toString());
            redisTemplate.opsForList().rightPush(key, objectMapper.writeValueAsString(turn));
            redisTemplate.opsForList().trim(key, -MAX_TURNS, -1);
            redisTemplate.expire(key, ttl);
        } catch (Exception ex) {
            log.warn("AI memory append failed: userId={}, error={}", userId, ex.getMessage());
        }
    }

    public List<AiChatTurn> history(Long userId, String sessionId, int limit) {
        try {
            List<String> raws = redisTemplate.opsForList().range(key(userId, sessionId), 0, -1);
            if (raws == null || raws.isEmpty()) {
                return List.of();
            }
            List<AiChatTurn> turns = new ArrayList<>();
            int from = Math.max(0, raws.size() - Math.max(1, limit));
            for (int i = from; i < raws.size(); i++) {
                try {
                    turns.add(objectMapper.readValue(raws.get(i), AiChatTurn.class));
                } catch (Exception ignored) {
                    // 跳过损坏记录
                }
            }
            return turns;
        } catch (Exception ex) {
            log.warn("AI memory read failed: userId={}, error={}", userId, ex.getMessage());
            return List.of();
        }
    }

    public void clear(Long userId, String sessionId) {
        try {
            redisTemplate.delete(key(userId, sessionId));
        } catch (Exception ex) {
            log.warn("AI memory clear failed: userId={}, error={}", userId, ex.getMessage());
        }
    }

    private String key(Long userId, String sessionId) {
        return "ai:memory:" + userId + ":" + sessionId;
    }
}
