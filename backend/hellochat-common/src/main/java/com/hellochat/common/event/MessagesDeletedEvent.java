package com.hellochat.common.event;

import java.util.List;

/**
 * 用户在某一端删除消息后，通知该用户的其他在线设备同步移除。
 * 删除只对当前账号生效，不影响其他会话成员。
 */
public record MessagesDeletedEvent(
        Long userId,
        Long conversationId,
        List<Long> messageIds
) {
}
