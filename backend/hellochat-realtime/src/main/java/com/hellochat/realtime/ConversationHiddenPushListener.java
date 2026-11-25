package com.hellochat.realtime;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.common.event.ConversationHiddenEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 会话删除后让当前用户的其他在线设备同步移除会话。
 */
@Component
public class ConversationHiddenPushListener {

    private static final Logger log = LoggerFactory.getLogger(ConversationHiddenPushListener.class);

    private final WsSessionRegistry registry;
    private final ObjectMapper objectMapper;

    public ConversationHiddenPushListener(WsSessionRegistry registry, ObjectMapper objectMapper) {
        this.registry = registry;
        this.objectMapper = objectMapper;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onHidden(ConversationHiddenEvent event) {
        try {
            Map<String, Object> frame = new LinkedHashMap<>();
            frame.put("type", "CONVERSATION_DELETE");
            frame.put("conversationId", event.conversationId());
            registry.pushToUser(event.userId(), objectMapper.writeValueAsString(frame));
        } catch (Exception ex) {
            log.warn("push conversation hidden failed: userId={}, conversationId={}",
                    event.userId(), event.conversationId(), ex);
        }
    }
}
