package com.hellochat.auth.infrastructure.redis;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.redis.core.SetOperations;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DeviceSessionRegistryTest {

    private static final long ABSOLUTE_SECONDS = 7 * 24 * 3600L;

    @Test
    void touchCapsSlidingTtlAtAbsoluteDeadline() throws Exception {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        @SuppressWarnings("unchecked")
        ValueOperations<String, String> values = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(values);

        DeviceSessionRegistry.SessionInfo info = sessionInfo("sid-1",
                Instant.now().minusSeconds(6 * 24 * 3600L));
        when(values.get("auth:device:sid-1"))
                .thenReturn(new ObjectMapper().writeValueAsString(info));
        when(redis.getExpire("auth:device:absolute:sid-1", TimeUnit.SECONDS))
                .thenReturn(24 * 3600L);

        DeviceSessionRegistry registry = registry(redis);

        assertTrue(registry.touch("sid-1", null));

        ArgumentCaptor<Duration> ttl = ArgumentCaptor.forClass(Duration.class);
        verify(values).set(eq("auth:device:sid-1"), anyString(), ttl.capture());
        assertEquals(24 * 3600L, ttl.getValue().toSeconds(),
                "refresh 只能续到绝对有效期，不能重新获得完整的 7 天");
    }

    @Test
    void touchRejectsSessionOlderThanAbsoluteLimit() throws Exception {
        StringRedisTemplate redis = mock(StringRedisTemplate.class);
        @SuppressWarnings("unchecked")
        ValueOperations<String, String> values = mock(ValueOperations.class);
        @SuppressWarnings("unchecked")
        SetOperations<String, String> sets = mock(SetOperations.class);
        when(redis.opsForValue()).thenReturn(values);
        when(redis.opsForSet()).thenReturn(sets);

        DeviceSessionRegistry.SessionInfo info = sessionInfo("sid-2",
                Instant.now().minusSeconds(ABSOLUTE_SECONDS + 60));
        when(values.get("auth:device:sid-2"))
                .thenReturn(new ObjectMapper().writeValueAsString(info));
        // 升级前没有绝对有效期 key，按 createdAt 判断已经超限
        when(redis.getExpire("auth:device:absolute:sid-2", TimeUnit.SECONDS))
                .thenReturn(-2L);

        DeviceSessionRegistry registry = registry(redis);

        assertFalse(registry.touch("sid-2", null));
        verify(redis).delete("auth:device:sid-2");
        verify(redis).delete("auth:device:absolute:sid-2");
    }

    private DeviceSessionRegistry registry(StringRedisTemplate redis) {
        return new DeviceSessionRegistry(redis, new ObjectMapper(),
                mock(ApplicationEventPublisher.class), ABSOLUTE_SECONDS);
    }

    private DeviceSessionRegistry.SessionInfo sessionInfo(String sessionId, Instant createdAt) {
        return new DeviceSessionRegistry.SessionInfo(
                sessionId, 1L, "device", "test", "127.0.0.1", "junit",
                createdAt.toString(), Instant.now().toString());
    }
}
