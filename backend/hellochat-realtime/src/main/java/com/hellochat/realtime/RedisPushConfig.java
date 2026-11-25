package com.hellochat.realtime;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.listener.ChannelTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;

import java.nio.charset.StandardCharsets;

@Configuration
public class RedisPushConfig {

    private static final Logger log = LoggerFactory.getLogger(RedisPushConfig.class);

    @Bean
    public RedisMessageListenerContainer redisMessageListenerContainer(
            RedisConnectionFactory connectionFactory,
            WsSessionRegistry registry,
            GatewayInstance self,
            ObjectMapper objectMapper) {
        RedisMessageListenerContainer container = new RedisMessageListenerContainer();
        container.setConnectionFactory(connectionFactory);
        container.addMessageListener((message, pattern) -> {
            try {
                String body = new String(message.getBody(), StandardCharsets.UTF_8);
                JsonNode node = objectMapper.readTree(body);
                Long userId = node.path("userId").asLong();
                String sessionId = node.path("closeSessionId").asText("");
                if (!sessionId.isBlank()) {
                    registry.closeSessionLocal(userId, sessionId);
                    return;
                }
                String payload = node.path("payload").asText();
                registry.pushLocal(userId, payload);
            } catch (Exception ex) {
                log.warn("handle remote push failed: {}", ex.getMessage());
            }
        }, new ChannelTopic("ws:gw:" + self.id()));
        return container;
    }
}
