package com.hellochat.redpacket.infrastructure.handler;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.outbox.application.OutboxEventHandler;
import com.hellochat.outbox.domain.OutboxEvent;
import com.hellochat.wallet.application.WalletService;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 领取记录已同步落库，Outbox 只负责把金额幂等入账到钱包。
 * 钱包流水的 RP_CLAIM:{packetId}:{userId} 唯一键保证至少一次投递不会重复加钱。
 */
@Component
public class RedPacketWalletCreditHandler implements OutboxEventHandler {

    private final ObjectMapper objectMapper;
    private final WalletService walletService;
    private final Counter creditedCounter;

    public RedPacketWalletCreditHandler(ObjectMapper objectMapper,
                                        WalletService walletService,
                                        MeterRegistry meterRegistry) {
        this.objectMapper = objectMapper;
        this.walletService = walletService;
        this.creditedCounter = Counter.builder("hellochat.redpacket.wallet.credited")
                .register(meterRegistry);
    }

    @Override
    public String eventType() {
        return "RED_PACKET_WALLET_CREDIT";
    }

    @Override
    @Transactional
    public void handle(OutboxEvent event) throws Exception {
        JsonNode node = objectMapper.readTree(event.getPayload());
        Long packetId = node.path("packetId").asLong();
        Long userId = node.path("userId").asLong();
        Long amount = node.path("amountCents").asLong();
        walletService.creditForRedPacketClaim(userId, packetId, amount);
        creditedCounter.increment();
    }
}
