package com.hellochat.common.event;

/**
 * 某个登录会话被撤销（用户主动下线其他设备或当前设备）。
 */
public record SessionRevokedEvent(Long userId, String sessionId) {
}
