package com.hellochat.realtime;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.common.event.MessageSentEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 消息持久化提交后统一推送：
 * - WebSocket SEND 与 REST 发送都走这里
 * - 通过 WsSessionRegistry 同时推送本机连接与远程网关
 */
@Component
public class MessagePushListener {

    private static final Logger log = LoggerFactory.getLogger(MessagePushListener.class);

    private final WsSessionRegistry registry;
    private final ObjectMapper objectMapper;

    public MessagePushListener(WsSessionRegistry registry, ObjectMapper objectMapper) {
        this.registry = registry;
        this.objectMapper = objectMapper;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onMessageSent(MessageSentEvent event) {
        try {
            Map<String, Object> push = new LinkedHashMap<>();
            push.put("type", "PUSH");
            push.put("serverMsgId", event.messageId());
            push.put("conversationId", event.conversationId());
            push.put("seq", event.seq());
            push.put("senderId", event.senderId());
            push.put("contentType", event.type());
            push.put("content", event.content());
            push.put("extra", event.extra());
            push.put("clientMsgId", event.clientMsgId());
            push.put("createdAt", event.createdAt());
            registry.pushToUsers(event.memberIds(), objectMapper.writeValueAsString(push), null);
        } catch (Exception ex) {
            log.warn("push message failed: conversationId={}", event.conversationId(), ex);
        }
    }
}
