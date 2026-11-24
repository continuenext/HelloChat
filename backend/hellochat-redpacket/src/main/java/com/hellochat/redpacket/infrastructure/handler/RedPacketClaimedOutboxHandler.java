package com.hellochat.redpacket.infrastructure.handler;

import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.outbox.application.OutboxEventHandler;
import com.hellochat.outbox.domain.OutboxEvent;
import com.hellochat.redpacket.infrastructure.mapper.RedPacketMapper;
import com.hellochat.redpacket.infrastructure.mapper.RedPacketRecordMapper;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;

/**
 * Outbox 消费：红包领取的异步落库。
 * 通过 (packet_id,user_id) 唯一键保证至少一次投递下的幂等。
 */
@Component
public class RedPacketClaimedOutboxHandler implements OutboxEventHandler {

    private static final Logger log = LoggerFactory.getLogger(RedPacketClaimedOutboxHandler.class);

    private final RedPacketRecordMapper recordMapper;
    private final RedPacketMapper redPacketMapper;
    private final ObjectMapper objectMapper;
    private final Counter persistedCounter;

    public RedPacketClaimedOutboxHandler(RedPacketRecordMapper recordMapper,
                                         RedPacketMapper redPacketMapper,
                                         ObjectMapper objectMapper,
                                         MeterRegistry meterRegistry) {
        this.recordMapper = recordMapper;
        this.redPacketMapper = redPacketMapper;
        this.objectMapper = objectMapper;
        this.persistedCounter = Counter.builder("hellochat.redpacket.claimed.persisted")
                .register(meterRegistry);
    }

    @Override
    public String eventType() {
        return "RED_PACKET_CLAIMED";
    }

    @Override
    @Transactional
    public void handle(OutboxEvent event) throws Exception {
        JsonNode node = objectMapper.readTree(event.getPayload());
        Long packetId = node.path("packetId").asLong();
        Long userId = node.path("userId").asLong();
        Long amount = node.path("amountCents").asLong();
        LocalDateTime claimedAt = parseTime(node.path("claimedAt").asText(null));

        int inserted = recordMapper.insertIgnore(
                IdWorker.getId(), packetId, userId, amount, claimedAt);
        if (inserted == 0) {
            // 已处理过（至少一次投递），跳过扣减，保证幂等
            return;
        }
        int updated = redPacketMapper.decrement(packetId, amount);
        if (updated == 0) {
            log.warn("red packet decrement skipped: packetId={}, userId={}, amount={}",
                    packetId, userId, amount);
        }
        redPacketMapper.markEmptyIfDone(packetId);
        persistedCounter.increment();
        log.debug("red packet claim persisted: packetId={}, userId={}, amount={}",
                packetId, userId, amount);
    }

    private LocalDateTime parseTime(String value) {
        if (value == null || value.isBlank()) {
            return LocalDateTime.now();
        }
        try {
            return LocalDateTime.parse(value);
        } catch (Exception ex) {
            return LocalDateTime.now();
        }
    }
}
