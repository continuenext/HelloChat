package com.hellochat.auth.api;

import com.hellochat.auth.api.dto.LoginRequest;
import com.hellochat.auth.api.dto.RefreshTokenRequest;
import com.hellochat.auth.api.dto.RegisterRequest;
import com.hellochat.auth.api.dto.TokenResponse;
import com.hellochat.auth.application.AuthService;
import com.hellochat.common.api.ApiResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private static final String BEARER_PREFIX = "Bearer ";

    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @PostMapping("/register")
    public ApiResponse<TokenResponse> register(@Valid @RequestBody RegisterRequest request) {
        return ApiResponse.ok(authService.register(request));
    }

    @PostMapping("/login")
    public ApiResponse<TokenResponse> login(@Valid @RequestBody LoginRequest request) {
        return ApiResponse.ok(authService.login(request));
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
}
