package com.hellochat.message.infrastructure.cache;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.common.event.MessageRecalledEvent;
import com.hellochat.common.event.MessageSentEvent;
import com.hellochat.message.api.dto.MessageResponse;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;

/**
 * 热消息缓存：Redis ZSET 保存会话最近的消息（最多 1000 条，TTL 7 天）。
 * MySQL 仍是唯一事实来源；缓存未命中时回源并回填。缓存故障不影响主链路。
 */
@Component
public class HotMessageCache {

    private static final Logger log = LoggerFactory.getLogger(HotMessageCache.class);

    private static final Duration TTL = Duration.ofDays(7);
    private static final int MAX_MESSAGES = 1000;

    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;
    private final Counter hitCounter;
    private final Counter missCounter;

    public HotMessageCache(StringRedisTemplate redisTemplate,
                           ObjectMapper objectMapper,
                           MeterRegistry meterRegistry) {
        this.redisTemplate = redisTemplate;
        this.objectMapper = objectMapper;
        this.hitCounter = Counter.builder("hellochat.hotcache.hit").register(meterRegistry);
        this.missCounter = Counter.builder("hellochat.hotcache.miss").register(meterRegistry);
    }

    /**
     * 读取最近 limit 条消息（升序）。只有缓存条目足够时才命中，否则回源 MySQL。
     */
    public List<MessageResponse> latest(Long conversationId, int limit) {
        try {
            Set<String> raw = redisTemplate.opsForZSet()
                    .reverseRange(key(conversationId), 0, limit - 1L);
            if (raw == null || raw.size() < limit) {
                missCounter.increment();
                return List.of();
            }
            List<MessageResponse> messages = new ArrayList<>(raw.size());
            for (String item : raw) {
                MessageResponse parsed = parse(item);
                if (parsed != null) {
                    messages.add(parsed);
                }
            }
            if (messages.size() < limit) {
                missCounter.increment();
                return List.of();
            }
            Collections.reverse(messages);
            redisTemplate.expire(key(conversationId), TTL);
            hitCounter.increment();
            return messages;
        } catch (Exception ex) {
            missCounter.increment();
            log.warn("hot cache read failed: conversationId={}, error={}", conversationId, ex.getMessage());
            return List.of();
        }
    }

    public void cacheAll(Long conversationId, List<MessageResponse> messages) {
        if (messages == null || messages.isEmpty()) {
            return;
        }
        try {
            String key = key(conversationId);
            for (MessageResponse message : messages) {
                redisTemplate.opsForZSet().add(
                        key, objectMapper.writeValueAsString(message), message.seq());
            }
            // 只保留分值最高的 MAX_MESSAGES 条
            redisTemplate.opsForZSet().removeRange(key, 0, -(MAX_MESSAGES + 1L));
            redisTemplate.expire(key, TTL);
        } catch (Exception ex) {
            log.warn("hot cache write failed: conversationId={}, error={}", conversationId, ex.getMessage());
        }
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onMessageSent(MessageSentEvent event) {
        MessageResponse message = new MessageResponse(
                event.messageId(),
                event.conversationId(),
                event.seq(),
                event.senderId(),
                event.type(),
                event.content(),
                event.clientMsgId(),
                event.createdAt(),
                event.extra(),
                false
        );
        cacheAll(event.conversationId(), List.of(message));
    }

    /**
     * 撤回后直接删除会话缓存，下一次历史查询回源 MySQL 取得遮蔽后的内容。
     */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onRecalled(MessageRecalledEvent event) {
        evict(event.conversationId());
    }

    public void evict(Long conversationId) {
        try {
            redisTemplate.delete(key(conversationId));
        } catch (Exception ex) {
            log.warn("hot cache evict failed: conversationId={}, error={}",
                    conversationId, ex.getMessage());
        }
    }

    private MessageResponse parse(String raw) {
        try {
            return objectMapper.readValue(raw, MessageResponse.class);
        } catch (Exception ex) {
            return null;
        }
    }

    private String key(Long conversationId) {
        return "msg:hot:" + conversationId;
    }
}
