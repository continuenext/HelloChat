package com.hellochat.wallet.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.wallet.api.dto.WalletLedgerEntryResponse;
import com.hellochat.wallet.api.dto.WalletLedgerPageResponse;
import com.hellochat.wallet.api.dto.WalletResponse;
import com.hellochat.wallet.domain.Wallet;
import com.hellochat.wallet.domain.WalletLedger;
import com.hellochat.wallet.infrastructure.mapper.WalletLedgerMapper;
import com.hellochat.wallet.infrastructure.mapper.WalletMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;

@Service
public class WalletService {

    private final WalletMapper walletMapper;
    private final WalletLedgerMapper ledgerMapper;
    private final RateLimitService rateLimitService;
    private final boolean demoRechargeEnabled;
    private final long maxRechargeCents;

    public WalletService(WalletMapper walletMapper,
                         WalletLedgerMapper ledgerMapper,
                         RateLimitService rateLimitService,
                         @Value("${app.wallet.demo-recharge-enabled:false}") boolean demoRechargeEnabled,
                         @Value("${app.wallet.max-recharge-cents:1000000}") long maxRechargeCents) {
        this.walletMapper = walletMapper;
        this.ledgerMapper = ledgerMapper;
        this.rateLimitService = rateLimitService;
        this.demoRechargeEnabled = demoRechargeEnabled;
        this.maxRechargeCents = maxRechargeCents;
    }

    @Transactional
    public WalletResponse getOrCreate(Long userId) {
        ensureWallet(userId);
        Wallet wallet = walletMapper.selectById(userId);
        return toResponse(wallet);
    }

    public WalletLedgerPageResponse ledger(Long userId, Long beforeId, int limit) {
        int size = Math.max(1, Math.min(limit, 50));
        LambdaQueryWrapper<WalletLedger> wrapper = new LambdaQueryWrapper<WalletLedger>()
                .eq(WalletLedger::getUserId, userId);
        if (beforeId != null && beforeId > 0) {
            wrapper.lt(WalletLedger::getId, beforeId);
        }
        wrapper.orderByDesc(WalletLedger::getId).last("LIMIT " + size);
        List<WalletLedger> rows = ledgerMapper.selectList(wrapper);
        List<WalletLedgerEntryResponse> entries = rows.stream()
                .map(row -> new WalletLedgerEntryResponse(
                        row.getId(),
                        row.getDirection(),
                        row.getAmount(),
                        row.getBalanceAfter(),
                        row.getBizType(),
                        row.getBizId(),
                        row.getRemark(),
                        row.getCreatedAt() == null ? null : row.getCreatedAt().toString()))
                .toList();
        Long nextBeforeId = entries.size() == size ? rows.get(rows.size() - 1).getId() : null;
        return new WalletLedgerPageResponse(entries, nextBeforeId);
    }

    @Transactional
    public WalletResponse recharge(Long userId, long amountCents, String clientRequestId) {
        if (!demoRechargeEnabled) {
            throw new BizException(ErrorCode.FORBIDDEN, "演示充值未开启");
        }
        if (amountCents < 1 || amountCents > maxRechargeCents) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "单次充值金额必须在 1 分到 " + maxRechargeCents + " 分之间");
        }
        String requestId = clientRequestId == null ? "" : clientRequestId.trim();
        if (requestId.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "clientRequestId 不能为空");
        }
        rateLimitService.check("rl:wallet_recharge:" + userId, 20, Duration.ofHours(1));
        change(userId, WalletLedger.DIRECTION_IN, amountCents,
                WalletLedger.TYPE_RECHARGE, requestId,
                "RECHARGE:" + userId + ":" + requestId, "演示充值");
        return toResponse(walletMapper.selectById(userId));
    }

    /**
     * 发红包时从发送者钱包扣款；金额进入红包托管，领取/退款时再入账。
     */
    @Transactional
    public void debitForRedPacket(Long userId, Long packetId, long amountCents) {
        change(userId, WalletLedger.DIRECTION_OUT, amountCents,
                WalletLedger.TYPE_RED_PACKET_CREATE, String.valueOf(packetId),
                "RP_CREATE:" + packetId, "发红包");
    }

    @Transactional
    public void creditForRedPacketClaim(Long userId, Long packetId, long amountCents) {
        change(userId, WalletLedger.DIRECTION_IN, amountCents,
                WalletLedger.TYPE_RED_PACKET_CLAIM, String.valueOf(packetId),
                "RP_CLAIM:" + packetId + ":" + userId, "领取红包");
    }

    @Transactional
    public void creditForRedPacketRefund(Long userId, Long packetId, long amountCents) {
        change(userId, WalletLedger.DIRECTION_IN, amountCents,
                WalletLedger.TYPE_RED_PACKET_REFUND, String.valueOf(packetId),
                "RP_REFUND:" + packetId, "红包过期退回");
    }

    private void change(Long userId,
                        String direction,
                        long amountCents,
                        String bizType,
                        String bizId,
                        String idempotencyKey,
                        String remark) {
        if (amountCents <= 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "金额必须大于 0");
        }
        ensureWallet(userId);
        Wallet wallet = walletMapper.selectForUpdate(userId);
        if (wallet == null) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "钱包不存在");
        }

        WalletLedger existing = ledgerMapper.selectOne(new LambdaQueryWrapper<WalletLedger>()
                .eq(WalletLedger::getIdempotencyKey, idempotencyKey));
        if (existing != null) {
            return;
        }

        long delta = WalletLedger.DIRECTION_IN.equals(direction) ? amountCents : -amountCents;
        long balanceAfter = wallet.getBalance() + delta;
        if (balanceAfter < 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "钱包余额不足");
        }

        int inserted = ledgerMapper.insertIgnore(
                IdWorker.getId(),
                userId,
                direction,
                amountCents,
                balanceAfter,
                bizType,
                bizId,
                idempotencyKey,
                remark,
                LocalDateTime.now());
        if (inserted == 0) {
            // 并发/重试场景：另一事务已经记账，余额已包含该笔变化
            return;
        }

        int updated = walletMapper.addBalance(userId, delta, LocalDateTime.now());
        if (updated == 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "钱包余额不足");
        }
    }

    private void ensureWallet(Long userId) {
        if (walletMapper.selectById(userId) != null) {
            return;
        }
        LocalDateTime now = LocalDateTime.now();
        Wallet wallet = new Wallet();
        wallet.setUserId(userId);
        wallet.setBalance(0L);
        wallet.setVersion(0);
        wallet.setCreatedAt(now);
        wallet.setUpdatedAt(now);
        try {
            walletMapper.insert(wallet);
        } catch (DuplicateKeyException ignored) {
            // 并发首次访问，另一个请求已创建
        }
    }

    private WalletResponse toResponse(Wallet wallet) {
        return new WalletResponse(
                wallet.getUserId(),
                wallet.getBalance() == null ? 0L : wallet.getBalance(),
                wallet.getUpdatedAt() == null ? null : wallet.getUpdatedAt().toString());
    }
}
