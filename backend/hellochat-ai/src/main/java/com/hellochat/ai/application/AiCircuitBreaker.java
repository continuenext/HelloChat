package com.hellochat.ai.application;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 轻量进程内熔断器：按 provider + model 维度统计连续失败。
 * 打开期间直接跳过模型调用，冷却后恢复。多实例部署时每个实例独立熔断。
 */
@Component
public class AiCircuitBreaker {

    private final int failureThreshold;
    private final long openMillis;
    private final Map<String, State> states = new ConcurrentHashMap<>();
    private final Counter openedCounter;
    private final Counter rejectedCounter;

    public AiCircuitBreaker(@Value("${app.ai.reliability.circuit-failure-threshold:5}") int failureThreshold,
                            @Value("${app.ai.reliability.circuit-open-seconds:60}") long openSeconds,
                            MeterRegistry meterRegistry) {
        this.failureThreshold = Math.max(1, failureThreshold);
        this.openMillis = Math.max(0, openSeconds) * 1000L;
        this.openedCounter = Counter.builder("hellochat.ai.circuit.events")
                .tag("event", "opened").register(meterRegistry);
        this.rejectedCounter = Counter.builder("hellochat.ai.circuit.events")
                .tag("event", "rejected").register(meterRegistry);
    }

    public boolean allow(String key) {
        State state = states.computeIfAbsent(key, ignored -> new State());
        synchronized (state) {
            if (!state.open) {
                if (state.halfOpen) {
                    rejectedCounter.increment();
                    return false;
                }
                return true;
            }
            if (System.currentTimeMillis() >= state.openUntil) {
                // 半开：只放行一次探测请求；成功重置，失败立即重新打开。
                state.open = false;
                state.halfOpen = true;
                return true;
            }
            rejectedCounter.increment();
            return false;
        }
    }

    public void recordSuccess(String key) {
        State state = states.computeIfAbsent(key, ignored -> new State());
        synchronized (state) {
            state.failures = 0;
            state.open = false;
            state.halfOpen = false;
        }
    }

    public void recordFailure(String key) {
        State state = states.computeIfAbsent(key, ignored -> new State());
        synchronized (state) {
            if (state.halfOpen) {
                state.halfOpen = false;
                state.open = true;
                state.openUntil = System.currentTimeMillis() + openMillis;
                openedCounter.increment();
                return;
            }
            state.failures++;
            if (!state.open && state.failures >= failureThreshold) {
                state.open = true;
                state.openUntil = System.currentTimeMillis() + openMillis;
                openedCounter.increment();
            }
        }
    }

    public boolean isOpen(String key) {
        State state = states.get(key);
        if (state == null) {
            return false;
        }
        synchronized (state) {
            return state.open && System.currentTimeMillis() < state.openUntil;
        }
    }

    private static final class State {
        private int failures;
        private boolean open;
        private boolean halfOpen;
        private long openUntil;
    }
}
