package com.hellochat.common.security;

/**
 * 认证通过后放入 SecurityContext 的当前用户信息。
 */
public record UserPrincipal(Long id, String username, String sessionId) {
    public UserPrincipal(Long id, String username) {
        this(id, username, null);
    }
}
