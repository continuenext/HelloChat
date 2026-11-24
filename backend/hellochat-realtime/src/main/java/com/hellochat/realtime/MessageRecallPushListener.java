package com.hellochat.realtime;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.common.event.MessageRecalledEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 撤回成功后推送 RECALL 帧，客户端把原气泡替换为“消息已撤回”。
 */
@Component
public class MessageRecallPushListener {

    private static final Logger log = LoggerFactory.getLogger(MessageRecallPushListener.class);

    private final WsSessionRegistry registry;
    private final ObjectMapper objectMapper;

    public MessageRecallPushListener(WsSessionRegistry registry, ObjectMapper objectMapper) {
        this.registry = registry;
        this.objectMapper = objectMapper;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onRecalled(MessageRecalledEvent event) {
        try {
            Map<String, Object> frame = new LinkedHashMap<>();
            frame.put("type", "RECALL");
            frame.put("conversationId", event.conversationId());
            frame.put("serverMsgId", event.messageId());
            frame.put("seq", event.seq());
            frame.put("operatorId", event.operatorId());
            frame.put("recalledAt", event.recalledAt());
            registry.pushToUsers(event.memberIds(), objectMapper.writeValueAsString(frame), null);
        } catch (Exception ex) {
            log.warn("push recall failed: conversationId={}, messageId={}",
                    event.conversationId(), event.messageId(), ex);
        }
    }
}
