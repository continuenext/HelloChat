package com.hellochat.redpacket.infrastructure.redis;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.redpacket.domain.RedPacket;
import com.hellochat.redpacket.domain.RedPacketRecord;
import com.hellochat.redpacket.infrastructure.mapper.RedPacketRecordMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 红包高并发领取的热状态：
 * - rp:plan:{id}     List，待领取的金额序列（分）
 * - rp:claimed:{id}  Set，已领取用户
 * - rp:ready:{id}    初始化标记
 * - rp:init:{id}     重建锁
 *
 * 全量数据仍在 MySQL；Redis 丢失时可从 split_plan + 领取记录重建。
 */
@Component
public class RedPacketRedisStore {

    private static final Logger log = LoggerFactory.getLogger(RedPacketRedisStore.class);

    private static final String PLAN_PREFIX = "rp:plan:";
    private static final String CLAIMED_PREFIX = "rp:claimed:";
    private static final String READY_PREFIX = "rp:ready:";
    private static final String INIT_LOCK_PREFIX = "rp:init:";
    private static final Duration INIT_LOCK_TTL = Duration.ofSeconds(10);

    private static final String CLAIM_LUA = """
            if redis.call('SISMEMBER', KEYS[2], ARGV[1]) == 1 then
                return 'D'
            end
            local amount = redis.call('LPOP', KEYS[1])
            if not amount then
                return 'E'
            end
            redis.call('SADD', KEYS[2], ARGV[1])
            return 'S:' .. amount
            """;

    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;
    private final RedPacketRecordMapper recordMapper;
    private final DefaultRedisScript<String> claimScript;

    public RedPacketRedisStore(StringRedisTemplate redisTemplate,
                               ObjectMapper objectMapper,
                               RedPacketRecordMapper recordMapper) {
        this.redisTemplate = redisTemplate;
        this.objectMapper = objectMapper;
        this.recordMapper = recordMapper;
        this.claimScript = new DefaultRedisScript<>(CLAIM_LUA, String.class);
    }

    public void initializeNew(RedPacket packet) {
        try {
            initialize(packet, parsePlan(packet), Set.of());
        } catch (Exception ex) {
            log.warn("initialize red packet cache failed: packetId={}, error={}",
                    packet.getId(), ex.getMessage());
        }
    }

    public boolean ensureInitialized(RedPacket packet) {
        String readyKey = READY_PREFIX + packet.getId();
        try {
            if (Boolean.TRUE.equals(redisTemplate.hasKey(readyKey))) {
                return true;
            }
            String lockKey = INIT_LOCK_PREFIX + packet.getId();
            Boolean locked = redisTemplate.opsForValue().setIfAbsent(lockKey, "1", INIT_LOCK_TTL);
            if (!Boolean.TRUE.equals(locked)) {
                Thread.sleep(50);
                return Boolean.TRUE.equals(redisTemplate.hasKey(readyKey));
            }
            try {
                if (Boolean.TRUE.equals(redisTemplate.hasKey(readyKey))) {
                    return true;
                }
                rebuildFromDatabase(packet);
                return true;
            } finally {
                redisTemplate.delete(lockKey);
            }
        } catch (Exception ex) {
            log.warn("ensure red packet cache failed: packetId={}, error={}",
                    packet.getId(), ex.getMessage());
            return false;
        }
    }

    private void rebuildFromDatabase(RedPacket packet) {
        List<Long> remaining = new ArrayList<>(parsePlan(packet));
        List<RedPacketRecord> records = recordMapper.selectList(
                new LambdaQueryWrapper<RedPacketRecord>()
                        .eq(RedPacketRecord::getPacketId, packet.getId())
                        .orderByAsc(RedPacketRecord::getClaimedAt));
        Set<Long> claimedUsers = new HashSet<>();
        for (RedPacketRecord record : records) {
            claimedUsers.add(record.getUserId());
            removeFirst(remaining, record.getAmount());
        }
        initialize(packet, remaining, claimedUsers);
        log.info("rebuilt red packet cache: packetId={}, remaining={}, claimedUsers={}",
                packet.getId(), remaining.size(), claimedUsers.size());
    }

    private void initialize(RedPacket packet, List<Long> remainingAmounts, Set<Long> claimedUsers) {
        String planKey = PLAN_PREFIX + packet.getId();
        String claimedKey = CLAIMED_PREFIX + packet.getId();
        String readyKey = READY_PREFIX + packet.getId();
        Duration ttl = ttl(packet);

        redisTemplate.delete(List.of(planKey, claimedKey, readyKey));
        if (!remainingAmounts.isEmpty()) {
            redisTemplate.opsForList().rightPushAll(planKey,
                    remainingAmounts.stream().map(String::valueOf).toList());
            redisTemplate.expire(planKey, ttl);
        }
        if (!claimedUsers.isEmpty()) {
            redisTemplate.opsForSet().add(claimedKey,
                    claimedUsers.stream().map(String::valueOf).toArray(String[]::new));
            redisTemplate.expire(claimedKey, ttl);
        }
        redisTemplate.opsForValue().set(readyKey, "1", ttl);
    }

    public ClaimResult claim(Long packetId, Long userId) {
        String result = redisTemplate.execute(
                claimScript,
                List.of(PLAN_PREFIX + packetId, CLAIMED_PREFIX + packetId),
                String.valueOf(userId));
        if (result == null) {
            return new ClaimResult(0, 0);
        }
        if ("D".equals(result)) {
            return new ClaimResult(-1, 0);
        }
        if ("E".equals(result)) {
            return new ClaimResult(0, 0);
        }
        if (result.startsWith("S:")) {
            return new ClaimResult(1, Long.parseLong(result.substring(2)));
        }
        return new ClaimResult(0, 0);
    }

    public void compensate(Long packetId, Long userId, long amount) {
        try {
            String planKey = PLAN_PREFIX + packetId;
            redisTemplate.opsForList().leftPush(planKey, String.valueOf(amount));
            redisTemplate.opsForSet().remove(CLAIMED_PREFIX + packetId, String.valueOf(userId));
        } catch (Exception ex) {
            log.warn("compensate red packet claim failed: packetId={}, userId={}, error={}",
                    packetId, userId, ex.getMessage());
        }
    }

    /**
     * 红包进入 EXPIRED / EMPTY 终态后清理热状态；DB 是最终事实来源，
     * 调用方必须在事务提交后再执行，失败也不影响退款正确性。
     */
    public void terminate(Long packetId) {
        try {
            redisTemplate.delete(List.of(
                    PLAN_PREFIX + packetId,
                    CLAIMED_PREFIX + packetId,
                    READY_PREFIX + packetId));
        } catch (Exception ex) {
            log.warn("terminate red packet cache failed: packetId={}, error={}",
                    packetId, ex.getMessage());
        }
    }

    public long remainCount(Long packetId) {
        Long size = redisTemplate.opsForList().size(PLAN_PREFIX + packetId);
        return size == null ? 0 : size;
    }

    public long claimedUserCount(Long packetId) {
        Long size = redisTemplate.opsForSet().size(CLAIMED_PREFIX + packetId);
        return size == null ? 0 : size;
    }

    private List<Long> parsePlan(RedPacket packet) {
        try {
            return objectMapper.readValue(packet.getSplitPlan(), new TypeReference<List<Long>>() {
            });
        } catch (Exception ex) {
            log.warn("parse split plan failed: packetId={}", packet.getId());
            return List.of();
        }
    }

    private void removeFirst(List<Long> amounts, Long target) {
        for (int i = 0; i < amounts.size(); i++) {
            if (amounts.get(i).equals(target)) {
                amounts.remove(i);
                return;
            }
        }
    }

    private Duration ttl(RedPacket packet) {
        Duration ttl = Duration.between(LocalDateTime.now(), packet.getExpireAt().plusDays(1));
        if (ttl.isNegative() || ttl.isZero()) {
            return Duration.ofHours(1);
        }
        return ttl;
    }

    public record ClaimResult(int status, long amount) {
    }
}
