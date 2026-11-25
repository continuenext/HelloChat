package com.hellochat.common.event;

/**
 * 站内通知事件：contact / group 等模块发布，notify 模块持久化，realtime 模块实时推送。
 * 阶段 1 使用 Spring 事件；拆微服务后可替换为 Kafka。
 */
public record NotificationEvent(
        Long userId,
        String type,
        String title,
        String content,
        String payload
) {
    public static final String FRIEND_REQUEST = "FRIEND_REQUEST";
    public static final String FRIEND_ACCEPTED = "FRIEND_ACCEPTED";
    public static final String GROUP_INVITE = "GROUP_INVITE";
    public static final String GROUP_REMOVED = "GROUP_REMOVED";
    public static final String GROUP_MENTION = "GROUP_MENTION";
    public static final String GROUP_JOIN_REQUEST = "GROUP_JOIN_REQUEST";
    public static final String GROUP_JOIN_APPROVED = "GROUP_JOIN_APPROVED";
    public static final String GROUP_JOIN_REJECTED = "GROUP_JOIN_REJECTED";
    public static final String GROUP_JOINED = "GROUP_JOINED";
    public static final String GROUP_MEMBER_MUTED = "GROUP_MEMBER_MUTED";
    public static final String GROUP_MEMBER_UNMUTED = "GROUP_MEMBER_UNMUTED";
    public static final String GROUP_MUTE_ALL = "GROUP_MUTE_ALL";
    public static final String GROUP_DISSOLVED = "GROUP_DISSOLVED";
    public static final String GROUP_OWNER_TRANSFERRED = "GROUP_OWNER_TRANSFERRED";
    public static final String MOMENT_PUBLISHED = "MOMENT_PUBLISHED";
    public static final String MOMENT_LIKE = "MOMENT_LIKE";
    public static final String MOMENT_COMMENT = "MOMENT_COMMENT";
    public static final String AI_USAGE_ALERT = "AI_USAGE_ALERT";
}
