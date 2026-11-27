package com.hellochat.ai.application;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AiCircuitBreakerTest {

    @Test
    void opensAfterConsecutiveFailuresAndRecoversOnSuccess() {
        AiCircuitBreaker breaker = new AiCircuitBreaker(2, 60, new SimpleMeterRegistry());
        assertTrue(breaker.allow("chat:primary"));
        breaker.recordFailure("chat:primary");
        assertTrue(breaker.allow("chat:primary"));
        breaker.recordFailure("chat:primary");
        assertFalse(breaker.allow("chat:primary"));
        assertTrue(breaker.isOpen("chat:primary"));

        breaker.recordSuccess("chat:primary");
        assertTrue(breaker.allow("chat:primary"));
    }

    @Test
    void halfOpenAllowsProbeAfterCooldown() throws InterruptedException {
        AiCircuitBreaker breaker = new AiCircuitBreaker(1, 1, new SimpleMeterRegistry());
        breaker.recordFailure("chat:primary");
        assertFalse(breaker.allow("chat:primary"));
        Thread.sleep(1_100L);
        // 冷却结束后放行一次半开探测；探测期间不再放行其他请求。
        assertTrue(breaker.allow("chat:primary"));
        assertFalse(breaker.allow("chat:primary"));
        // 探测失败立即重新打开。
        breaker.recordFailure("chat:primary");
        assertFalse(breaker.allow("chat:primary"));
    }

    @Test
    void separateKeysDoNotShareState() {
        AiCircuitBreaker breaker = new AiCircuitBreaker(1, 60, new SimpleMeterRegistry());
        breaker.recordFailure("chat:primary");
        assertFalse(breaker.allow("chat:primary"));
        assertTrue(breaker.allow("chat:fallback"));
    }
}
