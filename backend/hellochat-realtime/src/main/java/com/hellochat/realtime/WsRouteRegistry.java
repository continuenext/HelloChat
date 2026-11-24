package com.hellochat.realtime;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * 多网关部署时的 Redis 路由表：
 * - ws:route:{userId}       Set，保存该用户当前所在的网关实例 ID
 * - ws:instance:{gwId}      TTL key，网关存活心跳（60 秒）
 *
 * 推送时只向“其他存活实例”发布 Pub/Sub，避免重复投递。
 */
@Component
public class WsRouteRegistry {

    private static final Logger log = LoggerFactory.getLogger(WsRouteRegistry.class);

    private static final String ROUTE_PREFIX = "ws:route:";
    private static final String INSTANCE_PREFIX = "ws:instance:";
    private static final Duration INSTANCE_TTL = Duration.ofSeconds(60);

    private final StringRedisTemplate redisTemplate;
    private final GatewayInstance self;
    private final ScheduledExecutorService heartbeat =
            Executors.newSingleThreadScheduledExecutor(r -> {
                Thread thread = new Thread(r, "hellochat-ws-heartbeat");
                thread.setDaemon(true);
                return thread;
            });

    public WsRouteRegistry(StringRedisTemplate redisTemplate, GatewayInstance self) {
        this.redisTemplate = redisTemplate;
        this.self = self;
    }

    @PostConstruct
    public void startHeartbeat() {
        refreshInstance();
        heartbeat.scheduleAtFixedRate(this::refreshInstance, 20, 20, TimeUnit.SECONDS);
    }

    @PreDestroy
    public void stopHeartbeat() {
        heartbeat.shutdownNow();
        try {
            redisTemplate.delete(INSTANCE_PREFIX + self.id());
        } catch (Exception ex) {
            log.warn("delete gateway instance key failed: {}", ex.getMessage());
        }
    }

    public void registerUser(Long userId) {
        try {
            redisTemplate.opsForSet().add(ROUTE_PREFIX + userId, self.id());
            refreshInstance();
        } catch (Exception ex) {
            log.warn("register ws route failed: userId={}, error={}", userId, ex.getMessage());
        }
    }

    public void unregisterUser(Long userId) {
        try {
            String key = ROUTE_PREFIX + userId;
            redisTemplate.opsForSet().remove(key, self.id());
            Long size = redisTemplate.opsForSet().size(key);
            if (size != null && size == 0) {
                redisTemplate.delete(key);
            }
        } catch (Exception ex) {
            log.warn("unregister ws route failed: userId={}, error={}", userId, ex.getMessage());
        }
    }

    /**
     * 返回该用户所在的其他存活网关实例，并顺带清理宕机实例的残留路由。
     */
    public Set<String> otherInstances(Long userId) {
        Set<String> result = new HashSet<>();
        String key = ROUTE_PREFIX + userId;
        Set<String> members = redisTemplate.opsForSet().members(key);
        if (members == null || members.isEmpty()) {
            return result;
        }
        for (String instanceId : members) {
            if (self.id().equals(instanceId)) {
                continue;
            }
            if (Boolean.TRUE.equals(redisTemplate.hasKey(INSTANCE_PREFIX + instanceId))) {
                result.add(instanceId);
            } else {
                redisTemplate.opsForSet().remove(key, instanceId);
            }
        }
        return result;
    }

    private void refreshInstance() {
        try {
            redisTemplate.opsForValue()
                    .set(INSTANCE_PREFIX + self.id(), "1", INSTANCE_TTL);
        } catch (Exception ex) {
            log.warn("refresh gateway heartbeat failed: {}", ex.getMessage());
        }
    }
}
