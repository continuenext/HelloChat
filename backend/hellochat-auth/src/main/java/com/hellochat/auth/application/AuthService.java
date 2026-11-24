package com.hellochat.auth.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.hellochat.auth.api.dto.LoginRequest;
import com.hellochat.auth.api.dto.RegisterRequest;
import com.hellochat.auth.api.dto.TokenResponse;
import com.hellochat.auth.domain.UserAuth;
import com.hellochat.auth.infrastructure.mapper.UserAuthMapper;
import com.hellochat.auth.infrastructure.redis.SessionRegistry;
import com.hellochat.auth.infrastructure.redis.TokenBlacklist;
import com.hellochat.auth.security.JwtService;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.user.application.UserService;
import com.hellochat.user.domain.User;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private final UserService userService;
    private final UserAuthMapper userAuthMapper;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final TokenBlacklist tokenBlacklist;
    private final SessionRegistry sessionRegistry;

    public AuthService(UserService userService,
                       UserAuthMapper userAuthMapper,
                       PasswordEncoder passwordEncoder,
                       JwtService jwtService,
                       TokenBlacklist tokenBlacklist,
                       SessionRegistry sessionRegistry) {
        this.userService = userService;
        this.userAuthMapper = userAuthMapper;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.tokenBlacklist = tokenBlacklist;
        this.sessionRegistry = sessionRegistry;
    }

    @Transactional
    public TokenResponse register(RegisterRequest request) {
        String username = request.username().trim();
        if (userService.existsByUsername(username)) {
            throw new BizException(ErrorCode.USERNAME_TAKEN);
        }
        String nickname = request.nickname() == null || request.nickname().isBlank()
                ? username
                : request.nickname().trim();
        User user = userService.createUser(username, nickname);

        UserAuth auth = new UserAuth();
        auth.setUserId(user.getId());
        auth.setPasswordHash(passwordEncoder.encode(request.password()));
        userAuthMapper.insert(auth);
        return startSessionAndIssueTokens(user);
    }

    public TokenResponse login(LoginRequest request) {
        User user = userService.findByUsername(request.account().trim());
        if (user == null) {
            throw new BizException(ErrorCode.INVALID_CREDENTIALS);
        }
        UserAuth auth = userAuthMapper.selectOne(
                new LambdaQueryWrapper<UserAuth>().eq(UserAuth::getUserId, user.getId()));
        if (auth == null || !passwordEncoder.matches(request.password(), auth.getPasswordHash())) {
            throw new BizException(ErrorCode.INVALID_CREDENTIALS);
        }
        return startSessionAndIssueTokens(user);
    }

    /**
     * 刷新令牌：校验 refresh token，并轮换（旧 refresh token 立即失效）。
     */
    public TokenResponse refresh(String refreshToken) {
        JwtService.ParsedToken parsed = jwtService.parseRefresh(refreshToken);
        if (tokenBlacklist.isBlacklisted(parsed.jti())) {
            throw new BizException(ErrorCode.INVALID_REFRESH_TOKEN);
        }
        tokenBlacklist.blacklist(parsed.jti(), parsed.expiresAt());
        if (!sessionRegistry.isActive(parsed.userId())) {
            throw new BizException(ErrorCode.INVALID_REFRESH_TOKEN, "会话已超过最长有效期，请重新登录");
        }
        User user = userService.findById(parsed.userId());
        return issueTokens(user);
    }

    /**
     * 登出：把当前 access token 加入黑名单，并清除绝对会话，使 refresh token 也不能再用。
     */
    public void logout(String accessToken, String refreshToken) {
        try {
            JwtService.ParsedToken parsed = jwtService.parseAccess(accessToken);
            tokenBlacklist.blacklist(parsed.jti(), parsed.expiresAt());
            sessionRegistry.clear(parsed.userId());
        } catch (BizException ignored) {
            // access token 已过期或无效，仍尝试撤销 refresh token
        }
        if (refreshToken != null && !refreshToken.isBlank()) {
            try {
                JwtService.ParsedToken parsedRefresh = jwtService.parseRefresh(refreshToken);
                tokenBlacklist.blacklist(parsedRefresh.jti(), parsedRefresh.expiresAt());
            } catch (BizException ignored) {
                // refresh token 已过期或无效
            }
        }
    }

    private TokenResponse startSessionAndIssueTokens(User user) {
        sessionRegistry.start(user.getId());
        return issueTokens(user);
    }

    private TokenResponse issueTokens(User user) {
        JwtService.TokenPair pair = jwtService.issue(user.getId(), user.getUsername());
        return new TokenResponse(pair.accessToken(), pair.refreshToken(),
                pair.accessTtlSeconds(), "Bearer");
    }
}
