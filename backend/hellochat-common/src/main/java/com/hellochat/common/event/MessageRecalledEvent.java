package com.hellochat.common.event;

import java.util.List;

/**
 * 消息撤回事件：事务提交后清热缓存并实时通知会话成员。
 */
public record MessageRecalledEvent(
        Long conversationId,
        List<Long> memberIds,
        Long messageId,
        long seq,
        Long operatorId,
        String recalledAt
) {
}
