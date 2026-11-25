package com.hellochat.common.event;

/**
 * WebSocket 连接数从 0→1 或 1→0 时发布，用于触发好友在线状态刷新。
 */
public record UserConnectivityEvent(Long userId, boolean online) {
}
