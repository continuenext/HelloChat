package com.hellochat.realtime;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.common.event.PresenceChangedEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 把好友在线状态变化推送给相关用户的在线设备。
 */
@Component
public class PresencePushListener {

    private static final Logger log = LoggerFactory.getLogger(PresencePushListener.class);

    private final WsSessionRegistry registry;
    private final ObjectMapper objectMapper;

    public PresencePushListener(WsSessionRegistry registry, ObjectMapper objectMapper) {
        this.registry = registry;
        this.objectMapper = objectMapper;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onPresenceChanged(PresenceChangedEvent event) {
        try {
            Map<String, Object> frame = new LinkedHashMap<>();
            frame.put("type", "PRESENCE");
            frame.put("userId", event.userId());
            frame.put("presence", event.presence());
            String payload = objectMapper.writeValueAsString(frame);
            for (Long recipient : event.recipientIds()) {
                registry.pushToUser(recipient, payload);
            }
        } catch (Exception ex) {
            log.warn("push presence failed: userId={}", event.userId(), ex);
        }
    }
}
