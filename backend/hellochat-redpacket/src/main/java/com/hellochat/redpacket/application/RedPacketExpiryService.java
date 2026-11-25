package com.hellochat.redpacket.application;

import com.hellochat.common.lock.DistributedJobLock;
import com.hellochat.redpacket.domain.RedPacket;
import com.hellochat.redpacket.infrastructure.mapper.RedPacketMapper;
import com.hellochat.redpacket.infrastructure.redis.RedPacketRedisStore;
import com.hellochat.wallet.application.WalletService;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;

/**
 * 红包过期处理：行锁 + 事务内退款，多个实例同时扫描也不会重复退。
 */
@Service
public class RedPacketExpiryService {

    private static final Logger log = LoggerFactory.getLogger(RedPacketExpiryService.class);

    private final RedPacketMapper redPacketMapper;
    private final RedPacketRedisStore redisStore;
    private final WalletService walletService;
    private final TransactionTemplate transactionTemplate;
    private final DistributedJobLock jobLock;
    private final Counter expiredCounter;

    public RedPacketExpiryService(RedPacketMapper redPacketMapper,
                                  RedPacketRedisStore redisStore,
                                  WalletService walletService,
                                  PlatformTransactionManager transactionManager,
                                  DistributedJobLock jobLock,
                                  MeterRegistry meterRegistry) {
        this.redPacketMapper = redPacketMapper;
        this.redisStore = redisStore;
        this.walletService = walletService;
        this.transactionTemplate = new TransactionTemplate(transactionManager);
        this.jobLock = jobLock;
        this.expiredCounter = Counter.builder("hellochat.redpacket.expired").register(meterRegistry);
    }

    @Scheduled(
            fixedDelayString = "${app.redpacket.expire-scan-ms:60000}",
            initialDelayString = "${app.redpacket.expire-initial-delay-ms:20000}")
    public void scanExpired() {
        // 多实例下只让一个实例扫描；DB 行锁仍是对账/退款的最终保护
        jobLock.run("redpacket-expiry", Duration.ofMinutes(2), this::doScanExpired);
    }

    private void doScanExpired() {
        List<Long> ids = redPacketMapper.selectExpiredIds(LocalDateTime.now());
        for (Long id : ids) {
            try {
                Boolean expired = transactionTemplate.execute(status -> expireOne(id));
                if (Boolean.TRUE.equals(expired)) {
                    expiredCounter.increment();
                }
            } catch (Exception ex) {
                log.error("red packet expire failed: id={}, error={}", id, ex.getMessage(), ex);
            }
        }
    }

    private boolean expireOne(Long packetId) {
        RedPacket packet = redPacketMapper.selectByIdForUpdate(packetId);
        if (packet == null
                || !RedPacket.STATUS_ACTIVE.equals(packet.getStatus())
                || packet.getExpireAt() == null
                || !packet.getExpireAt().isBefore(LocalDateTime.now())) {
            return false;
        }

        long refund = packet.getRemainAmount() == null ? 0L : packet.getRemainAmount();
        LocalDateTime now = LocalDateTime.now();
        // 先以 CAS 写入终态（墓碑），再退款；同一事务内失败会一起回滚
        int updated = redPacketMapper.markExpired(packetId, refund, now);
        if (updated == 0) {
            return false;
        }

        // 仅新资金红包退款；历史 funded=0 数据只置状态，避免凭空造钱
        if (packet.getFunded() != null
                && packet.getFunded() == RedPacket.FUNDED_YES
                && refund > 0) {
            walletService.creditForRedPacketRefund(packet.getSenderId(), packetId, refund);
        }
        // DB 终态提交后再清理 Redis 热状态，避免读到“已过期但还剩 N 个”的旧计数
        registerAfterCommit(() -> redisStore.terminate(packetId));
        log.info("red packet expired: id={}, refundCents={}, funded={}",
                packetId, refund, packet.getFunded());
        return true;
    }

    private void registerAfterCommit(Runnable action) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    action.run();
                }
            });
        } else {
            action.run();
        }
    }
}
