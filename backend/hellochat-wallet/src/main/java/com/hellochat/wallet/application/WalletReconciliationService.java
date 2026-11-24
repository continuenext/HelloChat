package com.hellochat.wallet.application;

import com.hellochat.common.lock.DistributedJobLock;
import com.hellochat.wallet.infrastructure.mapper.WalletReconciliationMapper;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.List;

/**
 * 钱包/红包对账：
 * 1. 钱包余额 = 流水累计（IN - OUT）
 * 2. 红包总额 = 已领取金额 + 剩余金额 + 已退回金额（仅钱包托管红包）
 * 3. 领取记录最终必须有对应钱包入账流水
 */
@Service
public class WalletReconciliationService {

    private static final Logger log = LoggerFactory.getLogger(WalletReconciliationService.class);

    private final WalletReconciliationMapper mapper;
    private final DistributedJobLock jobLock;
    private final boolean enabled;
    private final Counter balanceMismatchCounter;
    private final Counter packetMismatchCounter;
    private final Counter uncreditedClaimCounter;

    public WalletReconciliationService(WalletReconciliationMapper mapper,
                                       DistributedJobLock jobLock,
                                       MeterRegistry meterRegistry,
                                       @Value("${app.wallet.reconcile-enabled:true}") boolean enabled) {
        this.mapper = mapper;
        this.jobLock = jobLock;
        this.enabled = enabled;
        this.balanceMismatchCounter = Counter.builder("hellochat.wallet.reconcile.mismatch")
                .tag("type", "balance").register(meterRegistry);
        this.packetMismatchCounter = Counter.builder("hellochat.wallet.reconcile.mismatch")
                .tag("type", "redpacket").register(meterRegistry);
        this.uncreditedClaimCounter = Counter.builder("hellochat.wallet.reconcile.uncredited_claims")
                .register(meterRegistry);
    }

    @Scheduled(
            fixedDelayString = "${app.wallet.reconcile-interval-ms:300000}",
            initialDelayString = "${app.wallet.reconcile-initial-delay-ms:30000}")
    public void scheduledReconcile() {
        if (!enabled) {
            return;
        }
        jobLock.run("wallet-reconcile", Duration.ofMinutes(4), this::doReconcile);
    }

    private void doReconcile() {
        try {
            Report report = reconcile();
            if (!report.balanceMismatchUserIds().isEmpty()) {
                log.warn("wallet reconciliation: balance mismatch users={}", report.balanceMismatchUserIds());
            }
            if (!report.packetMismatchIds().isEmpty()) {
                log.warn("wallet reconciliation: red packet mismatch ids={}", report.packetMismatchIds());
            }
            if (report.uncreditedClaims() > 0) {
                log.warn("wallet reconciliation: uncredited claims={} (Outbox may still be pending)",
                        report.uncreditedClaims());
            }
        } catch (Exception ex) {
            log.error("wallet reconciliation failed: {}", ex.getMessage(), ex);
        }
    }

    public Report reconcile() {
        List<Long> balanceMismatches = mapper.findBalanceMismatchUserIds();
        List<Long> packetMismatches = mapper.findPacketMismatchIds();
        long uncreditedClaims = mapper.countUncreditedClaims();
        balanceMismatchCounter.increment(balanceMismatches.size());
        packetMismatchCounter.increment(packetMismatches.size());
        uncreditedClaimCounter.increment(uncreditedClaims);
        return new Report(balanceMismatches, packetMismatches, uncreditedClaims);
    }

    public record Report(
            List<Long> balanceMismatchUserIds,
            List<Long> packetMismatchIds,
            long uncreditedClaims
    ) {
    }
}
