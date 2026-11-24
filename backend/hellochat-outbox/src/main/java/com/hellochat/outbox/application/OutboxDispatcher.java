package com.hellochat.outbox.application;

import com.hellochat.outbox.domain.OutboxEvent;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 本地 Outbox 派发器（开发/单机形态）。
 * 生产可替换为 Kafka Producer + 独立消费者；事件处理器接口保持不变。
 */
@Component
public class OutboxDispatcher {

    private static final Logger log = LoggerFactory.getLogger(OutboxDispatcher.class);

    private final OutboxService outboxService;
    private final Map<String, OutboxEventHandler> handlers = new HashMap<>();
    private final Counter processedCounter;
    private final Counter failedCounter;

    @Value("${app.outbox.enabled:true}")
    private boolean enabled;
    @Value("${app.outbox.batch-size:20}")
    private int batchSize;
    @Value("${app.outbox.max-retries:10}")
    private int maxRetries;
    @Value("${app.outbox.stuck-timeout-seconds:300}")
    private int stuckTimeoutSeconds;

    public OutboxDispatcher(OutboxService outboxService,
                            List<OutboxEventHandler> handlerList,
                            MeterRegistry meterRegistry) {
        this.outboxService = outboxService;
        for (OutboxEventHandler handler : handlerList) {
            OutboxEventHandler existing = handlers.putIfAbsent(handler.eventType(), handler);
            if (existing != null) {
                throw new IllegalStateException("duplicate outbox handler for " + handler.eventType());
            }
        }
        this.processedCounter = Counter.builder("hellochat.outbox.processed").register(meterRegistry);
        this.failedCounter = Counter.builder("hellochat.outbox.failed").register(meterRegistry);
    }

    @Scheduled(
            fixedDelayString = "${app.outbox.poll-interval-ms:1000}",
            initialDelayString = "${app.outbox.initial-delay-ms:5000}")
    public void poll() {
        if (!enabled) {
            return;
        }
        try {
            int recovered = outboxService.recoverStuck(stuckTimeoutSeconds);
            if (recovered > 0) {
                log.warn("recovered {} stuck outbox events", recovered);
            }
        } catch (Exception ex) {
            log.warn("recover stuck outbox events failed: {}", ex.getMessage());
        }

        List<OutboxEvent> events;
        try {
            events = outboxService.claim(batchSize);
        } catch (Exception ex) {
            log.warn("claim outbox events failed: {}", ex.getMessage());
            return;
        }

        for (OutboxEvent event : events) {
            OutboxEventHandler handler = handlers.get(event.getEventType());
            try {
                if (handler == null) {
                    throw new IllegalStateException("no handler for event type " + event.getEventType());
                }
                handler.handle(event);
                outboxService.markProcessed(event.getId());
                processedCounter.increment();
            } catch (Exception ex) {
                failedCounter.increment();
                outboxService.markFailed(event, maxRetries);
                log.warn("outbox event failed: id={}, type={}, error={}",
                        event.getId(), event.getEventType(), ex.getMessage());
            }
        }
    }
}
