package com.hellochat.realtime;

import io.netty.channel.Channel;
import io.netty.handler.codec.http.websocketx.TextWebSocketFrame;
import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 单机连接注册表：userId -> 多端 Channel。
 * 多实例部署时，这里会替换为 Redis 路由表 + 实例间消息转发。
 */
@Component
public class WsSessionRegistry {

    private final Map<Long, Set<Channel>> sessions = new ConcurrentHashMap<>();

    public void add(Long userId, Channel channel) {
        sessions.computeIfAbsent(userId, key -> ConcurrentHashMap.newKeySet()).add(channel);
    }

    public void remove(Long userId, Channel channel) {
        Set<Channel> channels = sessions.get(userId);
        if (channels == null) {
            return;
        }
        channels.remove(channel);
        if (channels.isEmpty()) {
            sessions.remove(userId, channels);
        }
    }

    public boolean isOnline(Long userId) {
        Set<Channel> channels = sessions.get(userId);
        return channels != null && !channels.isEmpty();
    }

    public int pushToUser(Long userId, String payload) {
        Set<Channel> channels = sessions.get(userId);
        if (channels == null) {
            return 0;
        }
        int count = 0;
        for (Channel channel : channels) {
            if (channel.isActive()) {
                channel.writeAndFlush(new TextWebSocketFrame(payload));
                count++;
            }
        }
        return count;
    }

    /**
     * 推送给多个用户的所有在线设备，可排除发起本次消息的 Channel。
     */
    public int pushToUsers(Collection<Long> userIds, String payload, Channel exclude) {
        int count = 0;
        for (Long userId : userIds) {
            Set<Channel> channels = sessions.get(userId);
            if (channels == null) {
                continue;
            }
            for (Channel channel : channels) {
                if (!channel.isActive() || channel == exclude) {
                    continue;
                }
                channel.writeAndFlush(new TextWebSocketFrame(payload));
                count++;
            }
        }
        return count;
    }
}
