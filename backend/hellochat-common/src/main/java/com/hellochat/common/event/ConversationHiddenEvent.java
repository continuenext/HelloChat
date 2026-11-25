package com.hellochat.common.event;

/**
 * 用户删除会话后，通知该用户的其他在线设备从列表移除。
 */
public record ConversationHiddenEvent(Long userId, Long conversationId) {
}
