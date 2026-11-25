package com.hellochat.auth.infrastructure.redis;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.auth.api.dto.SessionResponse;
import com.hellochat.common.event.SessionRevokedEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * 多设备会话登记：每个登录会话有独立 sid、设备信息和绝对有效期。
 * Redis 故障时 fail-open（登录/鉴权优先可用），但无法撤销其他设备。
 */
@Component
public class DeviceSessionRegistry {

    private static final Logger log = LoggerFactory.getLogger(DeviceSessionRegistry.class);
    private static final String SESSION_PREFIX = "auth:device:";
    private static final String USER_SESSIONS_PREFIX = "auth:user_sessions:";

    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;
    private final ApplicationEventPublisher eventPublisher;
    private final Duration sessionTtl;

    public DeviceSessionRegistry(StringRedisTemplate redisTemplate,
                                 ObjectMapper objectMapper,
                                 ApplicationEventPublisher eventPublisher,
                                 @Value("${app.jwt.absolute-session-seconds:604800}")
                                 long absoluteSessionSeconds) {
        this.redisTemplate = redisTemplate;
        this.objectMapper = objectMapper;
        this.eventPublisher = eventPublisher;
        this.sessionTtl = Duration.ofSeconds(Math.max(60, absoluteSessionSeconds));
    }

    public SessionInfo create(Long userId, String deviceId, String deviceName,
                              String ip, String userAgent) {
        Instant now = Instant.now();
        SessionInfo info = new SessionInfo(
                UUID.randomUUID().toString().replace("-", ""),
                userId,
                trim(deviceId, 64, "unknown"),
                trim(deviceName, 64, "未知设备"),
                trim(ip, 64, ""),
                trim(userAgent, 255, ""),
                now.toString(),
                now.toString());
        try {
            redisTemplate.opsForValue().set(sessionKey(info.sessionId()),
                    objectMapper.writeValueAsString(info), sessionTtl);
            String userKey = userSessionsKey(userId);
            redisTemplate.opsForSet().add(userKey, info.sessionId());
            redisTemplate.expire(userKey, sessionTtl);
        } catch (Exception ex) {
            log.warn("device session create failed: userId={}, error={}", userId, ex.getMessage());
        }
        return info;
    }

    public boolean isActive(String sessionId) {
        if (sessionId == null || sessionId.isBlank()) {
            return false;
        }
        try {
            return Boolean.TRUE.equals(redisTemplate.hasKey(sessionKey(sessionId)));
        } catch (Exception ex) {
            log.warn("device session check failed, fail-open: {}", ex.getMessage());
            return true;
        }
    }

    public SessionInfo find(String sessionId) {
        if (sessionId == null || sessionId.isBlank()) {
            return null;
        }
        try {
            String raw = redisTemplate.opsForValue().get(sessionKey(sessionId));
            return raw == null ? null : objectMapper.readValue(raw, SessionInfo.class);
        } catch (Exception ex) {
            log.warn("device session read failed: {}", ex.getMessage());
            return null;
        }
    }

    public void touch(String sessionId, String ip) {
        SessionInfo info = find(sessionId);
        if (info == null) {
            return;
        }
        SessionInfo updated = new SessionInfo(
                info.sessionId(), info.userId(), info.deviceId(), info.deviceName(),
                ip == null || ip.isBlank() ? info.ip() : trim(ip, 64, ""),
                info.userAgent(), info.createdAt(), Instant.now().toString());
        try {
            redisTemplate.opsForValue().set(sessionKey(sessionId),
                    objectMapper.writeValueAsString(updated), sessionTtl);
        } catch (Exception ex) {
            log.warn("device session touch failed: {}", ex.getMessage());
        }
    }

    public List<SessionResponse> list(Long userId, String currentSessionId) {
        List<SessionResponse> result = new ArrayList<>();
        try {
            Set<String> ids = redisTemplate.opsForSet().members(userSessionsKey(userId));
            if (ids == null || ids.isEmpty()) {
                return result;
            }
            for (String sid : ids) {
                SessionInfo info = find(sid);
                if (info == null) {
                    redisTemplate.opsForSet().remove(userSessionsKey(userId), sid);
                    continue;
                }
                result.add(new SessionResponse(
                        info.sessionId(),
                        info.deviceId(),
                        info.deviceName(),
                        info.ip(),
                        info.userAgent(),
                        info.createdAt(),
                        info.lastSeenAt(),
                        info.sessionId().equals(currentSessionId)));
            }
        } catch (Exception ex) {
            log.warn("device session list failed: userId={}, error={}", userId, ex.getMessage());
        }
        result.sort(Comparator.comparing(SessionResponse::lastSeenAt,
                Comparator.nullsLast(Comparator.reverseOrder())));
        return result;
    }

    public void revoke(Long userId, String sessionId) {
        SessionInfo info = find(sessionId);
        if (info == null || !info.userId().equals(userId)) {
            return;
        }
        try {
            redisTemplate.delete(sessionKey(sessionId));
            redisTemplate.opsForSet().remove(userSessionsKey(userId), sessionId);
        } finally {
            eventPublisher.publishEvent(new SessionRevokedEvent(userId, sessionId));
        }
    }

    private String sessionKey(String sid) {
        return SESSION_PREFIX + sid;
    }

    private String userSessionsKey(Long userId) {
        return USER_SESSIONS_PREFIX + userId;
    }

    private String trim(String value, int max, String fallback) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        String text = value.trim();
        return text.length() <= max ? text : text.substring(0, max);
    }

    public record SessionInfo(
            String sessionId,
            Long userId,
            String deviceId,
            String deviceName,
            String ip,
            String userAgent,
            String createdAt,
            String lastSeenAt
    ) {
    }
}
