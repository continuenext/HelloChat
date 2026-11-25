package com.hellochat.realtime;

import com.hellochat.common.event.SessionRevokedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * 撤销登录设备后立即关闭该设备的 WebSocket 连接。
 */
@Component
public class SessionRevokedListener {

    private final WsSessionRegistry registry;

    public SessionRevokedListener(WsSessionRegistry registry) {
        this.registry = registry;
    }

    @EventListener
    public void onRevoked(SessionRevokedEvent event) {
        registry.kickSession(event.userId(), event.sessionId());
    }
}
