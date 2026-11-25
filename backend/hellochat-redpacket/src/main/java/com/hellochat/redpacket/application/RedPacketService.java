package com.hellochat.redpacket.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.moderation.ContentModerationService;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.message.api.dto.MessageResponse;
import com.hellochat.message.application.MessageService;
import com.hellochat.message.domain.Conversation;
import com.hellochat.outbox.application.OutboxService;
import com.hellochat.redpacket.api.dto.ClaimResponse;
import com.hellochat.redpacket.api.dto.CreateRedPacketRequest;
import com.hellochat.redpacket.api.dto.RedPacketClaimStatusResponse;
import com.hellochat.redpacket.api.dto.RedPacketDetailResponse;
import com.hellochat.redpacket.api.dto.RedPacketRecordResponse;
import com.hellochat.redpacket.api.dto.RedPacketResponse;
import com.hellochat.redpacket.domain.RedPacket;
import com.hellochat.redpacket.domain.RedPacketRecord;
import com.hellochat.redpacket.infrastructure.mapper.RedPacketMapper;
import com.hellochat.redpacket.infrastructure.mapper.RedPacketRecordMapper;
import com.hellochat.redpacket.infrastructure.redis.RedPacketRedisStore;
import com.hellochat.user.application.UserService;
import com.hellochat.user.domain.User;
import com.hellochat.wallet.application.WalletService;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;

@Service
public class RedPacketService {

    private final RedPacketMapper redPacketMapper;
    private final RedPacketRecordMapper recordMapper;
    private final RedPacketRedisStore redisStore;
    private final MessageService messageService;
    private final UserService userService;
    private final OutboxService outboxService;
    private final WalletService walletService;
    private final RateLimitService rateLimitService;
    private final ObjectMapper objectMapper;
    private final ContentModerationService moderationService;
    private final Counter createdCounter;
    private final Counter claimedCounter;
    private final int expireHours;

    public RedPacketService(RedPacketMapper redPacketMapper,
                            RedPacketRecordMapper recordMapper,
                            RedPacketRedisStore redisStore,
                            MessageService messageService,
                            UserService userService,
                            OutboxService outboxService,
                            WalletService walletService,
                            RateLimitService rateLimitService,
                            ObjectMapper objectMapper,
                            ContentModerationService moderationService,
                            MeterRegistry meterRegistry,
                            @Value("${app.redpacket.expire-hours:24}") int expireHours) {
        this.redPacketMapper = redPacketMapper;
        this.recordMapper = recordMapper;
        this.redisStore = redisStore;
        this.messageService = messageService;
        this.userService = userService;
        this.outboxService = outboxService;
        this.walletService = walletService;
        this.rateLimitService = rateLimitService;
        this.objectMapper = objectMapper;
        this.moderationService = moderationService;
        this.createdCounter = Counter.builder("hellochat.redpacket.created").register(meterRegistry);
        this.claimedCounter = Counter.builder("hellochat.redpacket.claimed").register(meterRegistry);
        this.expireHours = expireHours;
    }

    @Transactional
    public RedPacketResponse create(Long userId, CreateRedPacketRequest request) {
        String type = request.type() == null ? "" : request.type().trim().toUpperCase();
        if (!RedPacket.TYPE_LUCKY.equals(type) && !RedPacket.TYPE_NORMAL.equals(type)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "红包类型只能是 LUCKY 或 NORMAL");
        }
        long totalAmount = request.totalAmountCents();
        int count = request.count();
        if (totalAmount < count) {
            throw new BizException(ErrorCode.BAD_REQUEST, "每个红包至少 1 分");
        }
        if (!messageService.isMember(request.conversationId(), userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "你不在该会话中");
        }
        String conversationType = messageService.conversationType(request.conversationId());
        if (Conversation.TYPE_SINGLE.equals(conversationType)) {
            if (!RedPacket.TYPE_NORMAL.equals(type)) {
                throw new BizException(ErrorCode.BAD_REQUEST, "单聊只能发送普通红包");
            }
            if (count != 1) {
                throw new BizException(ErrorCode.BAD_REQUEST, "单聊红包个数必须为 1");
            }
        } else {
            long memberCount = messageService.memberCount(request.conversationId());
            if (count > memberCount) {
                throw new BizException(ErrorCode.BAD_REQUEST,
                        "红包个数不能超过会话成员数（当前 " + memberCount + " 人）");
            }
        }
        rateLimitService.check("rl:redpacket_create:" + userId, 10, Duration.ofMinutes(1));

        RedPacket existing = redPacketMapper.selectOne(new LambdaQueryWrapper<RedPacket>()
                .eq(RedPacket::getSenderId, userId)
                .eq(RedPacket::getClientRequestId, request.clientRequestId()));
        if (existing != null) {
            return toResponse(existing, null);
        }

        String blessing = request.blessing() == null || request.blessing().isBlank()
                ? "恭喜发财，大吉大利"
                : request.blessing().trim();
        moderationService.check(blessing);
        List<Long> plan = generatePlan(type, totalAmount, count);
        LocalDateTime now = LocalDateTime.now();

        RedPacket packet = new RedPacket();
        packet.setConversationId(request.conversationId());
        packet.setSenderId(userId);
        packet.setClientRequestId(request.clientRequestId());
        packet.setType(type);
        packet.setTotalAmount(totalAmount);
        packet.setTotalCount(count);
        packet.setRemainAmount(totalAmount);
        packet.setRemainCount(count);
        packet.setBlessing(blessing);
        try {
            packet.setSplitPlan(objectMapper.writeValueAsString(plan));
        } catch (Exception ex) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "生成红包失败");
        }
        packet.setStatus(RedPacket.STATUS_ACTIVE);
        packet.setFunded(RedPacket.FUNDED_YES);
        packet.setRefundAmount(0L);
        packet.setExpireAt(now.plusHours(expireHours));
        packet.setCreatedAt(now);
        packet.setUpdatedAt(now);
        try {
            redPacketMapper.insert(packet);
        } catch (DuplicateKeyException ex) {
            RedPacket raced = redPacketMapper.selectOne(new LambdaQueryWrapper<RedPacket>()
                    .eq(RedPacket::getSenderId, userId)
                    .eq(RedPacket::getClientRequestId, request.clientRequestId()));
            if (raced != null) {
                return toResponse(raced, null);
            }
            throw new BizException(ErrorCode.CONFLICT, "红包重复发送");
        }

        // 与红包记录、红包消息在同一事务中扣款；余额不足则整体回滚
        walletService.debitForRedPacket(userId, packet.getId(), totalAmount);

        Map<String, Object> content = new LinkedHashMap<>();
        content.put("packetId", String.valueOf(packet.getId()));
        content.put("blessing", blessing);
        content.put("type", type);
        content.put("count", count);
        content.put("totalAmountCents", totalAmount);
        String contentJson;
        try {
            contentJson = objectMapper.writeValueAsString(content);
        } catch (Exception ex) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "生成红包消息失败");
        }
        MessageResponse message = messageService.sendRedPacket(
                userId, request.conversationId(), packet.getId(), contentJson);

        RedPacket initializedPacket = packet;
        registerAfterCommit(() -> redisStore.initializeNew(initializedPacket));
        createdCounter.increment();
        return toResponse(packet, message.id());
    }

    @Transactional
    public ClaimResponse claim(Long userId, Long packetId) {
        // 行锁把同一红包的领取、过期退款串行化，避免“退款后又被领走”
        RedPacket packet = redPacketMapper.selectByIdForUpdate(packetId);
        if (packet == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "红包不存在");
        }
        if (!messageService.isMember(packet.getConversationId(), userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "你不在该会话中");
        }
        if (packet.getSenderId().equals(userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "不能领取自己发送的红包");
        }
        if (!messageService.isMemberAt(packet.getConversationId(), userId, packet.getCreatedAt())) {
            throw new BizException(ErrorCode.FORBIDDEN, "红包发送后加入的成员不能领取");
        }

        RedPacketRecord existingRecord = findRecord(packetId, userId);
        if (existingRecord != null) {
            return new ClaimResponse(packetId, existingRecord.getAmount(), remainCount(packet), true);
        }
        if (packet.getFunded() == null || packet.getFunded() != RedPacket.FUNDED_YES) {
            // 钱包上线前的历史红包没有资金来源，不允许再领取
            throw new BizException(ErrorCode.CONFLICT, "红包已过期");
        }
        if (!RedPacket.STATUS_ACTIVE.equals(packet.getStatus())) {
            throw new BizException(ErrorCode.CONFLICT,
                    RedPacket.STATUS_EXPIRED.equals(packet.getStatus()) ? "红包已过期" : "红包已被领完");
        }
        if (packet.getExpireAt().isBefore(LocalDateTime.now())) {
            throw new BizException(ErrorCode.CONFLICT, "红包已过期");
        }
        rateLimitService.check("rl:redpacket_claim:" + userId, 60, Duration.ofMinutes(1));

        if (!redisStore.ensureInitialized(packet)) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "红包服务暂不可用，请稍后重试");
        }
        RedPacketRedisStore.ClaimResult result = redisStore.claim(packetId, userId);
        if (result.status() == -1) {
            RedPacketRecord racedRecord = findRecord(packetId, userId);
            if (racedRecord != null) {
                return new ClaimResponse(packetId, racedRecord.getAmount(), remainCount(packet), true);
            }
            throw new BizException(ErrorCode.CONFLICT, "你已经领取过该红包");
        }
        if (result.status() == 0) {
            throw new BizException(ErrorCode.CONFLICT, "红包已被领完或已过期");
        }

        long amount = result.amount();
        int inserted = recordMapper.insertIgnore(
                IdWorker.getId(), packetId, userId, amount, LocalDateTime.now());
        if (inserted == 0) {
            // Redis 状态与数据库不一致时，回滚这次 Redis 占用，按已领取幂等返回
            redisStore.compensate(packetId, userId, amount);
            RedPacketRecord record = findRecord(packetId, userId);
            if (record != null) {
                return new ClaimResponse(packetId, record.getAmount(), remainCount(packet), true);
            }
            throw new BizException(ErrorCode.CONFLICT, "你已经领取过该红包");
        }

        // 领取记录先同步落库并扣减余量，保证过期退款不会和未落库的领取冲突
        registerRollbackCompensation(packetId, userId, amount);
        int updated = redPacketMapper.decrement(packetId, amount);
        if (updated == 0) {
            throw new BizException(ErrorCode.CONFLICT, "红包已被领完或已过期");
        }
        redPacketMapper.markEmptyIfDone(packetId);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("packetId", String.valueOf(packetId));
        payload.put("userId", String.valueOf(userId));
        payload.put("amountCents", amount);
        payload.put("claimedAt", LocalDateTime.now().toString());
        String payloadJson;
        try {
            payloadJson = objectMapper.writeValueAsString(payload);
        } catch (Exception ex) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "领取失败，请重试");
        }
        outboxService.append("RED_PACKET_WALLET_CREDIT", "RED_PACKET", String.valueOf(packetId), payloadJson);

        claimedCounter.increment();
        RedPacket fresh = redPacketMapper.selectById(packetId);
        return new ClaimResponse(packetId, amount,
                fresh == null || fresh.getRemainCount() == null ? 0 : fresh.getRemainCount(), false);
    }

    /**
     * 批量查询当前用户在指定红包中的领取状态，供聊天加载时恢复红包卡片。
     */
    public List<RedPacketClaimStatusResponse> claimStatuses(Long userId, List<Long> packetIds) {
        if (packetIds == null || packetIds.isEmpty()) {
            return List.of();
        }
        List<Long> ids = packetIds.stream()
                .filter(java.util.Objects::nonNull)
                .distinct()
                .limit(100)
                .toList();
        if (ids.isEmpty()) {
            return List.of();
        }
        rateLimitService.check("rl:rp_status:" + userId, 120, Duration.ofMinutes(1));

        List<RedPacket> packets = redPacketMapper.selectBatchIds(ids);
        Map<Long, RedPacketRecord> myRecords = new LinkedHashMap<>();
        for (RedPacketRecord record : recordMapper.selectList(
                new LambdaQueryWrapper<RedPacketRecord>()
                        .eq(RedPacketRecord::getUserId, userId)
                        .in(RedPacketRecord::getPacketId, ids))) {
            myRecords.put(record.getPacketId(), record);
        }
        List<RedPacketClaimStatusResponse> result = new ArrayList<>();
        for (RedPacket packet : packets) {
            if (!messageService.isMember(packet.getConversationId(), userId)) {
                continue;
            }
            RedPacketRecord record = myRecords.get(packet.getId());
            result.add(new RedPacketClaimStatusResponse(
                    packet.getId(),
                    record != null,
                    record == null ? null : record.getAmount()));
        }
        return result;
    }

    public RedPacketDetailResponse detail(Long userId, Long packetId) {
        RedPacket packet = redPacketMapper.selectById(packetId);
        if (packet == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "红包不存在");
        }
        if (!messageService.isMember(packet.getConversationId(), userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "你不在该会话中");
        }
        List<RedPacketRecord> records = recordMapper.selectList(
                new LambdaQueryWrapper<RedPacketRecord>()
                        .eq(RedPacketRecord::getPacketId, packetId)
                        .orderByAsc(RedPacketRecord::getClaimedAt));
        List<RedPacketRecordResponse> recordResponses = records.stream()
                .map(record -> {
                    User user = userService.findById(record.getUserId());
                    return new RedPacketRecordResponse(
                            user.getId(),
                            user.getNickname(),
                            record.getAmount(),
                            record.getClaimedAt() == null ? null : record.getClaimedAt().toString()
                    );
                })
                .toList();
        RedPacketRecord myRecord = records.stream()
                .filter(record -> record.getUserId().equals(userId))
                .findFirst()
                .orElse(null);
        long claimedAmount = records.stream().mapToLong(RedPacketRecord::getAmount).sum();
        return new RedPacketDetailResponse(
                packet.getId(),
                packet.getConversationId(),
                packet.getSenderId(),
                packet.getType(),
                packet.getTotalAmount(),
                packet.getTotalCount(),
                packet.getRemainAmount(),
                packet.getRemainCount(),
                packet.getRefundAmount() == null ? 0L : packet.getRefundAmount(),
                packet.getRefundedAt() == null ? null : packet.getRefundedAt().toString(),
                packet.getBlessing(),
                packet.getStatus(),
                packet.getExpireAt() == null ? null : packet.getExpireAt().toString(),
                packet.getCreatedAt() == null ? null : packet.getCreatedAt().toString(),
                myRecord != null,
                myRecord == null ? null : myRecord.getAmount(),
                records.size(),
                claimedAmount,
                recordResponses
        );
    }

    private long remainCount(RedPacket packet) {
        return packet.getRemainCount() == null ? 0 : packet.getRemainCount();
    }

    private RedPacketRecord findRecord(Long packetId, Long userId) {
        return recordMapper.selectOne(new LambdaQueryWrapper<RedPacketRecord>()
                .eq(RedPacketRecord::getPacketId, packetId)
                .eq(RedPacketRecord::getUserId, userId));
    }

    private List<Long> generatePlan(String type, long totalAmount, int count) {
        List<Long> plan = new ArrayList<>(count);
        if (RedPacket.TYPE_NORMAL.equals(type)) {
            long base = totalAmount / count;
            long remainder = totalAmount % count;
            for (int i = 0; i < count; i++) {
                plan.add(base + (i < remainder ? 1 : 0));
            }
            return plan;
        }

        long remainAmount = totalAmount;
        int remainCount = count;
        ThreadLocalRandom random = ThreadLocalRandom.current();
        for (int i = 0; i < count - 1; i++) {
            long max = Math.min(remainAmount - (remainCount - 1), 2 * (remainAmount / remainCount));
            max = Math.max(1, max);
            long amount = random.nextLong(1, max + 1);
            plan.add(amount);
            remainAmount -= amount;
            remainCount -= 1;
        }
        plan.add(remainAmount);
        return plan;
    }

    private RedPacketResponse toResponse(RedPacket packet, Long messageId) {
        long dbRemain = packet.getRemainCount() == null ? 0 : packet.getRemainCount();
        // 终态红包以 DB 为准，避免 Redis TTL 尚未到期时展示“已过期但还剩 N 个”
        long remain = RedPacket.STATUS_ACTIVE.equals(packet.getStatus())
                ? Math.max(dbRemain, redisStore.remainCount(packet.getId()))
                : dbRemain;
        return new RedPacketResponse(
                packet.getId(),
                packet.getConversationId(),
                packet.getSenderId(),
                packet.getType(),
                packet.getTotalAmount(),
                packet.getTotalCount(),
                packet.getBlessing(),
                packet.getStatus(),
                remain,
                packet.getExpireAt() == null ? null : packet.getExpireAt().toString(),
                messageId
        );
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

    private void registerRollbackCompensation(Long packetId, Long userId, long amount) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status != TransactionSynchronization.STATUS_COMMITTED) {
                        redisStore.compensate(packetId, userId, amount);
                    }
                }
            });
        }
    }
}
