package com.hellochat.common.event;

import java.util.List;

/**
 * 用户在线状态变化。recipientIds 是需要在实时连接中收到变化的好友。
 */
public record PresenceChangedEvent(
        Long userId,
        String presence,
        List<Long> recipientIds
) {
}
