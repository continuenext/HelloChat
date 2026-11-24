package com.hellochat.realtime;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.common.event.NotificationEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 站内通知的实时推送：notify 模块负责持久化，本监听器负责通过 WebSocket 推送 NOTIFY 帧。
 */
@Component
public class NotificationWsListener {

    private static final Logger log = LoggerFactory.getLogger(NotificationWsListener.class);

    private final WsSessionRegistry registry;
    private final ObjectMapper objectMapper;

    public NotificationWsListener(WsSessionRegistry registry, ObjectMapper objectMapper) {
        this.registry = registry;
        this.objectMapper = objectMapper;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onNotification(NotificationEvent event) {
        if (event == null || event.userId() == null) {
            return;
        }
        try {
            Map<String, Object> frame = new LinkedHashMap<>();
            frame.put("type", "NOTIFY");
            frame.put("notifyType", event.type());
            frame.put("title", event.title());
            frame.put("content", event.content());
            frame.put("payload", event.payload());
            frame.put("createdAt", Instant.now().toString());
            registry.pushToUser(event.userId(), objectMapper.writeValueAsString(frame));
        } catch (Exception ex) {
            log.warn("push notification failed: userId={}", event.userId(), ex);
        }
    }
}
