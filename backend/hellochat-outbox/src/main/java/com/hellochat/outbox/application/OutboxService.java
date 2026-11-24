package com.hellochat.outbox.application;

import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.hellochat.outbox.domain.OutboxEvent;
import com.hellochat.outbox.infrastructure.mapper.OutboxEventMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

@Service
public class OutboxService {

    private final OutboxEventMapper outboxEventMapper;

    public OutboxService(OutboxEventMapper outboxEventMapper) {
        this.outboxEventMapper = outboxEventMapper;
    }

    /**
     * 与业务数据在同一个事务中写入 Outbox，保证“业务提交 = 事件不丢”。
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void append(String eventType, String aggregateType, String aggregateId, String payload) {
        LocalDateTime now = LocalDateTime.now();
        OutboxEvent event = new OutboxEvent();
        event.setEventType(eventType);
        event.setAggregateType(aggregateType);
        event.setAggregateId(aggregateId);
        event.setPayload(payload);
        event.setStatus(OutboxEvent.STATUS_PENDING);
        event.setRetryCount(0);
        event.setNextRetryAt(now);
        event.setCreatedAt(now);
        event.setUpdatedAt(now);
        outboxEventMapper.insert(event);
    }

    /**
     * 认领一批待处理事件：SELECT ... FOR UPDATE SKIP LOCKED + 置为 PROCESSING。
     */
    @Transactional
    public List<OutboxEvent> claim(int limit) {
        List<OutboxEvent> events = outboxEventMapper.selectPendingForUpdate(limit, LocalDateTime.now());
        if (events.isEmpty()) {
            return events;
        }
        List<Long> ids = events.stream().map(OutboxEvent::getId).toList();
        outboxEventMapper.update(null, new LambdaUpdateWrapper<OutboxEvent>()
                .in(OutboxEvent::getId, ids)
                .set(OutboxEvent::getStatus, OutboxEvent.STATUS_PROCESSING)
                .set(OutboxEvent::getUpdatedAt, LocalDateTime.now()));
        events.forEach(event -> event.setStatus(OutboxEvent.STATUS_PROCESSING));
        return events;
    }

    public void markProcessed(Long eventId) {
        LocalDateTime now = LocalDateTime.now();
        outboxEventMapper.update(null, new LambdaUpdateWrapper<OutboxEvent>()
                .eq(OutboxEvent::getId, eventId)
                .set(OutboxEvent::getStatus, OutboxEvent.STATUS_PROCESSED)
                .set(OutboxEvent::getProcessedAt, now)
                .set(OutboxEvent::getUpdatedAt, now));
    }

    public void markFailed(OutboxEvent event, int maxRetries) {
        int retryCount = (event.getRetryCount() == null ? 0 : event.getRetryCount()) + 1;
        LocalDateTime now = LocalDateTime.now();
        LambdaUpdateWrapper<OutboxEvent> update = new LambdaUpdateWrapper<OutboxEvent>()
                .eq(OutboxEvent::getId, event.getId())
                .set(OutboxEvent::getRetryCount, retryCount)
                .set(OutboxEvent::getUpdatedAt, now);
        if (retryCount >= maxRetries) {
            update.set(OutboxEvent::getStatus, OutboxEvent.STATUS_FAILED);
        } else {
            long backoffSeconds = Math.min(300L, 1L << Math.min(retryCount, 8));
            update.set(OutboxEvent::getStatus, OutboxEvent.STATUS_PENDING)
                    .set(OutboxEvent::getNextRetryAt, now.plusSeconds(backoffSeconds));
        }
        outboxEventMapper.update(null, update);
    }

    public int recoverStuck(int stuckSeconds) {
        LocalDateTime now = LocalDateTime.now();
        return outboxEventMapper.recoverStuck(now.minusSeconds(stuckSeconds), now);
    }

    public long pendingCount() {
        return outboxEventMapper.countPending();
    }
}
