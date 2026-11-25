package com.hellochat.auth.security;

import com.hellochat.auth.infrastructure.redis.DeviceSessionRegistry;
import com.hellochat.auth.infrastructure.redis.TokenBlacklist;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;

/**
 * 解析 Bearer Access Token，校验后写入 SecurityContext。
 * 注意：本类不注册为 Spring Bean，避免被 Servlet 容器重复注册为全局 Filter。
 */
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    public static final String AUTH_ERROR_ATTRIBUTE = "auth.error";

    private final JwtService jwtService;
    private final TokenBlacklist tokenBlacklist;
    private final DeviceSessionRegistry sessionRegistry;

    public JwtAuthenticationFilter(JwtService jwtService, TokenBlacklist tokenBlacklist,
                                   DeviceSessionRegistry sessionRegistry) {
        this.jwtService = jwtService;
        this.tokenBlacklist = tokenBlacklist;
        this.sessionRegistry = sessionRegistry;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String header = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (header == null || !header.startsWith("Bearer ")) {
            filterChain.doFilter(request, response);
            return;
        }

        String token = header.substring("Bearer ".length()).trim();
        try {
            JwtService.ParsedToken parsed = jwtService.parseAccess(token);
            if (tokenBlacklist.isBlacklisted(parsed.jti())) {
                throw new BizException(ErrorCode.TOKEN_INVALID, "令牌已失效，请重新登录");
            }
            if (!sessionRegistry.isActive(parsed.sessionId())) {
                throw new BizException(ErrorCode.TOKEN_INVALID, "登录设备已下线，请重新登录");
            }
            UserPrincipal principal = new UserPrincipal(
                    parsed.userId(), parsed.username(), parsed.sessionId());
            UsernamePasswordAuthenticationToken authentication =
                    new UsernamePasswordAuthenticationToken(
                            principal, null, List.of(new SimpleGrantedAuthority("ROLE_USER")));
            authentication.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
            SecurityContextHolder.getContext().setAuthentication(authentication);
        } catch (BizException ex) {
            SecurityContextHolder.clearContext();
            request.setAttribute(AUTH_ERROR_ATTRIBUTE, ex.getMessage());
        }

        filterChain.doFilter(request, response);
    }
}
