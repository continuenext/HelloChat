package com.hellochat.realtime;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.common.event.MessagesDeletedEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 用户删除消息后通知其其他在线设备同步移除。
 */
@Component
public class MessageDeletePushListener {

    private static final Logger log = LoggerFactory.getLogger(MessageDeletePushListener.class);

    private final WsSessionRegistry registry;
    private final ObjectMapper objectMapper;

    public MessageDeletePushListener(WsSessionRegistry registry, ObjectMapper objectMapper) {
        this.registry = registry;
        this.objectMapper = objectMapper;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onDeleted(MessagesDeletedEvent event) {
        try {
            Map<String, Object> frame = new LinkedHashMap<>();
            frame.put("type", "MESSAGE_DELETE");
            frame.put("conversationId", event.conversationId());
            frame.put("messageIds", event.messageIds());
            registry.pushToUser(event.userId(), objectMapper.writeValueAsString(frame));
        } catch (Exception ex) {
            log.warn("push message delete failed: userId={}, conversationId={}",
                    event.userId(), event.conversationId(), ex);
        }
    }
}
