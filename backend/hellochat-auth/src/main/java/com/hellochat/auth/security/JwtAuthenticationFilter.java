package com.hellochat.auth.security;

import com.hellochat.auth.infrastructure.redis.DeviceSessionRegistry;
import com.hellochat.auth.infrastructure.redis.TokenBlacklist;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.Duration;
import java.util.List;

/**
 * 解析 Bearer Access Token，校验后写入 SecurityContext。
 * <p>文件内容接口还需要支持 &lt;img&gt; 直接访问，因此额外接受只在该路径有效的
 * HttpOnly 媒体 Cookie；普通 API 不读取 Cookie，避免引入 CSRF 面。</p>
 * 注意：本类不注册为 Spring Bean，避免被 Servlet 容器重复注册为全局 Filter。
 */
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    public static final String AUTH_ERROR_ATTRIBUTE = "auth.error";
    public static final String MEDIA_COOKIE = "hc_media";
    private static final String MEDIA_PATH = "/api/v1/files/content";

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
        boolean mediaRequest = MEDIA_PATH.equals(request.getRequestURI());
        String token = null;
        boolean fromMediaCookie = false;
        if (header != null && header.startsWith("Bearer ")) {
            token = header.substring("Bearer ".length()).trim();
        } else if (mediaRequest) {
            token = cookieValue(request, MEDIA_COOKIE);
            fromMediaCookie = token != null;
        }
        if (token == null) {
            filterChain.doFilter(request, response);
            return;
        }

        try {
            JwtService.ParsedToken parsed = fromMediaCookie
                    ? jwtService.parseMedia(token)
                    : jwtService.parseAccess(token);
            if (!fromMediaCookie && tokenBlacklist.isBlacklisted(parsed.jti())) {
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
            if (!fromMediaCookie && !isLogoutRequest(request)
                    && !mediaCookieMatchesSession(request, parsed.sessionId())) {
                // 首次携带 access token 的请求顺便下发媒体 Cookie，老会话也能立即恢复图片显示
                setMediaCookie(request, response, parsed);
            }
        } catch (BizException ex) {
            SecurityContextHolder.clearContext();
            request.setAttribute(AUTH_ERROR_ATTRIBUTE, ex.getMessage());
        }

        filterChain.doFilter(request, response);
    }

    private boolean mediaCookieMatchesSession(HttpServletRequest request, String sessionId) {
        String value = cookieValue(request, MEDIA_COOKIE);
        if (value == null) {
            return false;
        }
        try {
            return sessionId != null && sessionId.equals(jwtService.parseMedia(value).sessionId());
        } catch (BizException ex) {
            return false;
        }
    }

    private void setMediaCookie(HttpServletRequest request, HttpServletResponse response,
                                JwtService.ParsedToken parsed) {
        if (parsed.sessionId() == null) {
            return;
        }
        String mediaToken = jwtService.issueMedia(
                parsed.userId(), parsed.username(), parsed.sessionId());
        ResponseCookie cookie = ResponseCookie.from(MEDIA_COOKIE, mediaToken)
                .httpOnly(true)
                .secure(isSecure(request))
                // 只发给文件内容接口，普通 API 不接收这个 Cookie
                .path(MEDIA_PATH)
                .sameSite("Lax")
                .maxAge(Duration.ofSeconds(jwtService.mediaTtlSeconds()))
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    private boolean isLogoutRequest(HttpServletRequest request) {
        return "/api/v1/auth/logout".equals(request.getRequestURI());
    }

    private boolean isSecure(HttpServletRequest request) {
        if (request.isSecure()) {
            return true;
        }
        String forwarded = request.getHeader("X-Forwarded-Proto");
        return forwarded != null && forwarded.toLowerCase().startsWith("https");
    }

    private String cookieValue(HttpServletRequest request, String name) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return null;
        }
        for (Cookie cookie : cookies) {
            if (name.equals(cookie.getName()) && cookie.getValue() != null
                    && !cookie.getValue().isBlank()) {
                return cookie.getValue();
            }
        }
        return null;
    }
}
