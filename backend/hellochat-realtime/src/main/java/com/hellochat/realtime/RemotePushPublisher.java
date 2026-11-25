package com.hellochat.realtime;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 跨网关推送：向目标实例的 Redis Pub/Sub 频道发布 {userId, payload}。
 * Pub/Sub 是 fire-and-forget；消息已持久化，实例/网络故障时由客户端重连后的离线同步兜底。
 */
@Component
public class RemotePushPublisher {

    private static final Logger log = LoggerFactory.getLogger(RemotePushPublisher.class);

    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;
    private final Counter remoteCounter;
    private final Counter failureCounter;

    public RemotePushPublisher(StringRedisTemplate redisTemplate,
                               ObjectMapper objectMapper,
                               MeterRegistry meterRegistry) {
        this.redisTemplate = redisTemplate;
        this.objectMapper = objectMapper;
        this.remoteCounter = Counter.builder("hellochat.ws.push.remote").register(meterRegistry);
        this.failureCounter = Counter.builder("hellochat.ws.push.remote.failure").register(meterRegistry);
    }

    public void publish(String gatewayInstanceId, Long userId, String payload) {
        Map<String, Object> message = new LinkedHashMap<>();
        message.put("userId", userId);
        message.put("payload", payload);
        publish(gatewayInstanceId, message);
    }

    public void publishSessionKick(String gatewayInstanceId, Long userId, String sessionId) {
        Map<String, Object> message = new LinkedHashMap<>();
        message.put("userId", userId);
        message.put("closeSessionId", sessionId);
        publish(gatewayInstanceId, message);
    }

    private void publish(String gatewayInstanceId, Map<String, Object> message) {
        try {
            redisTemplate.convertAndSend(
                    "ws:gw:" + gatewayInstanceId,
                    objectMapper.writeValueAsString(message));
            remoteCounter.increment();
        } catch (Exception ex) {
            failureCounter.increment();
            log.warn("remote push publish failed: gateway={}, userId={}, error={}",
                    gatewayInstanceId, message.get("userId"), ex.getMessage());
        }
    }
}
