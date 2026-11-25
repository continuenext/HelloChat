package com.hellochat.auth.api;

import com.hellochat.auth.api.dto.LoginRequest;
import com.hellochat.auth.api.dto.RefreshTokenRequest;
import com.hellochat.auth.api.dto.RegisterRequest;
import com.hellochat.auth.api.dto.SessionResponse;
import com.hellochat.auth.api.dto.TokenResponse;
import com.hellochat.auth.application.AuthService;
import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private static final String BEARER_PREFIX = "Bearer ";

    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @PostMapping("/register")
    public ApiResponse<TokenResponse> register(@Valid @RequestBody RegisterRequest request,
                                               HttpServletRequest servletRequest) {
        return ApiResponse.ok(authService.register(request,
                clientIp(servletRequest), servletRequest.getHeader("User-Agent")));
    }

    @PostMapping("/login")
    public ApiResponse<TokenResponse> login(@Valid @RequestBody LoginRequest request,
                                            HttpServletRequest servletRequest) {
        return ApiResponse.ok(authService.login(request,
                clientIp(servletRequest), servletRequest.getHeader("User-Agent")));
    }

    @GetMapping("/sessions")
    public ApiResponse<List<SessionResponse>> sessions(
            @AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(authService.sessions(requireId(principal), principal.sessionId()));
    }

    @DeleteMapping("/sessions/{sessionId}")
    public ApiResponse<Void> revokeSession(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("sessionId") String sessionId) {
        authService.revokeSession(requireId(principal), sessionId);
        return ApiResponse.ok();
    }

    @PostMapping("/refresh")
    public ApiResponse<TokenResponse> refresh(@Valid @RequestBody RefreshTokenRequest request) {
        return ApiResponse.ok(authService.refresh(request.refreshToken()));
    }

    @PostMapping("/logout")
    public ApiResponse<Void> logout(
            @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authorization,
            @Valid @RequestBody(required = false) RefreshTokenRequest request) {
        if (authorization != null && authorization.startsWith(BEARER_PREFIX)) {
            authService.logout(
                    authorization.substring(BEARER_PREFIX.length()).trim(),
                    request == null ? null : request.refreshToken());
        }
        return ApiResponse.ok();
    }

    private Long requireId(UserPrincipal principal) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return principal.id();
    }

    private String clientIp(HttpServletRequest request) {
        if (request == null) {
            return "";
        }
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        String realIp = request.getHeader("X-Real-IP");
        return realIp == null || realIp.isBlank() ? request.getRemoteAddr() : realIp;
    }
}
