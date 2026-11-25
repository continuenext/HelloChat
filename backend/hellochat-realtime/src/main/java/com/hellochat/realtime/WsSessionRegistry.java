package com.hellochat.realtime;

import com.hellochat.common.event.UserConnectivityEvent;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.netty.channel.Channel;
import io.netty.handler.codec.http.websocketx.TextWebSocketFrame;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 本机连接注册表 + 集群推送入口：
 * - 本地 sessions：userId -> 多端 Channel
 * - Redis 路由：用户连接所在的网关实例
 * - 远程推送：其他实例通过 Redis Pub/Sub 接收
 */
@Component
public class WsSessionRegistry {

    private static final Logger log = LoggerFactory.getLogger(WsSessionRegistry.class);

    private final Map<Long, Set<Channel>> sessions = new ConcurrentHashMap<>();
    private final AtomicInteger connectionCount = new AtomicInteger();
    private final WsRouteRegistry routeRegistry;
    private final RemotePushPublisher remotePushPublisher;
    private final ApplicationEventPublisher eventPublisher;

    public WsSessionRegistry(WsRouteRegistry routeRegistry,
                             RemotePushPublisher remotePushPublisher,
                             ApplicationEventPublisher eventPublisher,
                             MeterRegistry meterRegistry) {
        this.routeRegistry = routeRegistry;
        this.remotePushPublisher = remotePushPublisher;
        this.eventPublisher = eventPublisher;
        Gauge.builder("hellochat.ws.connections", connectionCount, AtomicInteger::get)
                .description("当前实例的 WebSocket 连接数")
                .register(meterRegistry);
        Gauge.builder("hellochat.ws.local.users", sessions, Map::size)
                .description("当前实例在线的用户数")
                .register(meterRegistry);
    }

    public void add(Long userId, Channel channel) {
        final boolean[] firstLocal = {false};
        sessions.compute(userId, (key, channels) -> {
            Set<Channel> set = channels == null ? ConcurrentHashMap.newKeySet() : channels;
            if (set.isEmpty()) {
                firstLocal[0] = true;
            }
            set.add(channel);
            return set;
        });
        connectionCount.incrementAndGet();
        // SADD 幂等；注册路由后其他实例才可跨网关投递
        routeRegistry.registerUser(userId);
        if (firstLocal[0]) {
            eventPublisher.publishEvent(new UserConnectivityEvent(userId, true));
        }
    }

    public void remove(Long userId, Channel channel) {
        final boolean[] removed = {false};
        final boolean[] lastLocal = {false};
        sessions.computeIfPresent(userId, (key, channels) -> {
            removed[0] = channels.remove(channel);
            if (channels.isEmpty()) {
                lastLocal[0] = true;
                routeRegistry.unregisterUser(userId);
                return null;
            }
            return channels;
        });
        if (removed[0]) {
            connectionCount.decrementAndGet();
        }
        if (lastLocal[0]) {
            eventPublisher.publishEvent(new UserConnectivityEvent(userId, false));
        }
    }

    public boolean isOnline(Long userId) {
        Set<Channel> channels = sessions.get(userId);
        return channels != null && !channels.isEmpty();
    }

    public void closeSessionLocal(Long userId, String sessionId) {
        Set<Channel> channels = sessions.get(userId);
        if (channels == null || sessionId == null) {
            return;
        }
        for (Channel channel : channels) {
            if (sessionId.equals(channel.attr(WsFrameHandler.SESSION_ID).get())) {
                channel.close();
            }
        }
    }

    /**
     * 撤销某个登录设备：关闭该 sid 的本地连接，并通知其他网关清理。
     */
    public void kickSession(Long userId, String sessionId) {
        closeSessionLocal(userId, sessionId);
        try {
            for (String instanceId : routeRegistry.otherInstances(userId)) {
                remotePushPublisher.publishSessionKick(instanceId, userId, sessionId);
            }
        } catch (Exception ex) {
            log.warn("remote session kick failed: userId={}, sid={}, error={}",
                    userId, sessionId, ex.getMessage());
        }
    }

    /**
     * 推送给用户的所有在线设备（本机 + 其他网关）。
     */
    public int pushToUser(Long userId, String payload) {
        int local = pushLocal(userId, payload);
        publishRemote(userId, payload);
        return local;
    }

    /**
     * 推送给多个用户；exclude 只排除本机的发起连接，远程实例仍会收到。
     */
    public int pushToUsers(Collection<Long> userIds, String payload, Channel exclude) {
        int count = 0;
        for (Long userId : userIds) {
            count += pushLocal(userId, payload, exclude);
            publishRemote(userId, payload);
        }
        return count;
    }

    /**
     * 仅推送给本机连接（远程 Pub/Sub 订阅者调用，避免回环）。
     */
    public int pushLocal(Long userId, String payload) {
        return pushLocal(userId, payload, null);
    }

    private int pushLocal(Long userId, String payload, Channel exclude) {
        Set<Channel> channels = sessions.get(userId);
        if (channels == null) {
            return 0;
        }
        int count = 0;
        for (Channel channel : channels) {
            if (!channel.isActive() || channel == exclude) {
                continue;
            }
            channel.writeAndFlush(new TextWebSocketFrame(payload));
            count++;
        }
        return count;
    }

    private void publishRemote(Long userId, String payload) {
        try {
            Set<String> instances = routeRegistry.otherInstances(userId);
            for (String instanceId : instances) {
                remotePushPublisher.publish(instanceId, userId, payload);
            }
        } catch (Exception ex) {
            // 远程推送失败不影响本机投递；消息已持久化，重连后可同步
            log.warn("remote push failed: userId={}, error={}", userId, ex.getMessage());
        }
    }
}
