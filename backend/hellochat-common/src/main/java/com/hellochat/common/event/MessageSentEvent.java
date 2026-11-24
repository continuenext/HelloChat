package com.hellochat.common.event;

import java.util.List;

/**
 * 消息已持久化事件（事务提交后由 realtime 推送、hot cache 写入）。
 * 阶段 1 使用 Spring 事件；拆微服务后替换为 Kafka + Outbox。
 */
public record MessageSentEvent(
        Long conversationId,
        List<Long> memberIds,
        Long messageId,
        Long senderId,
        long seq,
        String type,
        String content,
        String extra,
        String clientMsgId,
        String createdAt
) {
}

