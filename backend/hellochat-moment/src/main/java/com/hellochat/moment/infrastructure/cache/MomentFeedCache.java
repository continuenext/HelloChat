package com.hellochat.moment.infrastructure.cache;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.moment.api.dto.FeedResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.Collection;

/**
 * 朋友圈第一页缓存。好友发布/删除动态时批量清除相关用户缓存；
 * 点赞/评论计数允许在 TTL 内短暂陈旧。
 */
@Component
public class MomentFeedCache {

    private static final Logger log = LoggerFactory.getLogger(MomentFeedCache.class);
    private static final int FIRST_PAGE_LIMIT = 20;

    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;
    private final Duration ttl;

    public MomentFeedCache(StringRedisTemplate redisTemplate,
                           ObjectMapper objectMapper,
                           @Value("${app.moment.feed-cache-seconds:15}") long ttlSeconds) {
        this.redisTemplate = redisTemplate;
        this.objectMapper = objectMapper;
        this.ttl = Duration.ofSeconds(Math.max(1, ttlSeconds));
    }

    public FeedResponse get(Long userId, int limit) {
        if (limit != FIRST_PAGE_LIMIT) {
            return null;
        }
        try {
            String raw = redisTemplate.opsForValue().get(key(userId));
            return raw == null ? null : objectMapper.readValue(raw, FeedResponse.class);
        } catch (Exception ex) {
            log.debug("moment feed cache read failed: userId={}, error={}", userId, ex.getMessage());
            return null;
        }
    }

    public void put(Long userId, FeedResponse feed, int limit) {
        if (limit != FIRST_PAGE_LIMIT) {
            return;
        }
        try {
            redisTemplate.opsForValue().set(key(userId), objectMapper.writeValueAsString(feed), ttl);
        } catch (Exception ex) {
            log.debug("moment feed cache write failed: userId={}, error={}", userId, ex.getMessage());
        }
    }

    public void evictUsers(Collection<Long> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return;
        }
        try {
            redisTemplate.delete(userIds.stream().map(this::key).toList());
        } catch (Exception ex) {
            log.debug("moment feed cache evict failed: error={}", ex.getMessage());
        }
    }

    private String key(Long userId) {
        return "moment:feed:" + userId + ":" + FIRST_PAGE_LIMIT;
    }
}
