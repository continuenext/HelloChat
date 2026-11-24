package com.hellochat.outbox.application;

import com.hellochat.outbox.domain.OutboxEvent;

/**
 * Outbox 事件处理器。当前由本地派发器调用；
 * 接入 Kafka 后可替换为 Kafka 消费者，业务处理逻辑保持不变。
 * 处理器必须幂等（至少一次投递）。
 */
public interface OutboxEventHandler {

    String eventType();

    void handle(OutboxEvent event) throws Exception;
}
