package com.hellochat.auth.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.hellochat.auth.api.dto.LoginRequest;
import com.hellochat.auth.api.dto.RegisterRequest;
import com.hellochat.auth.api.dto.SessionResponse;
import com.hellochat.auth.api.dto.TokenResponse;
import com.hellochat.auth.domain.UserAuth;
import com.hellochat.auth.infrastructure.mapper.UserAuthMapper;
import com.hellochat.auth.infrastructure.redis.DeviceSessionRegistry;
import com.hellochat.auth.infrastructure.redis.TokenBlacklist;
import com.hellochat.auth.security.JwtService;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.user.application.UserService;
import com.hellochat.user.domain.User;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
public class AuthService {

    private final UserService userService;
    private final UserAuthMapper userAuthMapper;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final TokenBlacklist tokenBlacklist;
    private final DeviceSessionRegistry deviceSessionRegistry;

    public AuthService(UserService userService,
                       UserAuthMapper userAuthMapper,
                       PasswordEncoder passwordEncoder,
                       JwtService jwtService,
                       TokenBlacklist tokenBlacklist,
                       DeviceSessionRegistry deviceSessionRegistry) {
        this.userService = userService;
        this.userAuthMapper = userAuthMapper;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.tokenBlacklist = tokenBlacklist;
        this.deviceSessionRegistry = deviceSessionRegistry;
    }

    @Transactional
    public TokenResponse register(RegisterRequest request, String ip, String userAgent) {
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
        return startSessionAndIssueTokens(user, request.deviceId(), request.deviceName(), ip, userAgent);
    }

    public TokenResponse login(LoginRequest request, String ip, String userAgent) {
        User user = userService.findByUsername(request.account().trim());
        if (user == null) {
            throw new BizException(ErrorCode.INVALID_CREDENTIALS);
        }
        UserAuth auth = userAuthMapper.selectOne(
                new LambdaQueryWrapper<UserAuth>().eq(UserAuth::getUserId, user.getId()));
        if (auth == null || !passwordEncoder.matches(request.password(), auth.getPasswordHash())) {
            throw new BizException(ErrorCode.INVALID_CREDENTIALS);
        }
        return startSessionAndIssueTokens(user, request.deviceId(), request.deviceName(), ip, userAgent);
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
        DeviceSessionRegistry.SessionInfo session = deviceSessionRegistry.find(parsed.sessionId());
        if (session == null || !session.userId().equals(parsed.userId())) {
            throw new BizException(ErrorCode.INVALID_REFRESH_TOKEN, "登录设备已下线，请重新登录");
        }
        if (!deviceSessionRegistry.touch(parsed.sessionId(), null)) {
            throw new BizException(ErrorCode.INVALID_REFRESH_TOKEN, "登录已超过最长有效期，请重新登录");
        }
        User user = userService.findById(parsed.userId());
        return issueTokens(user, parsed.sessionId());
    }

    /**
     * 登出：把当前 access token 加入黑名单，并清除绝对会话，使 refresh token 也不能再用。
     */
    public void logout(String accessToken, String refreshToken) {
        try {
            JwtService.ParsedToken parsed = jwtService.parseAccess(accessToken);
            tokenBlacklist.blacklist(parsed.jti(), parsed.expiresAt());
            deviceSessionRegistry.revoke(parsed.userId(), parsed.sessionId());
        } catch (BizException ignored) {
            // access token 已过期或无效，仍尝试撤销 refresh token
        }
        if (refreshToken != null && !refreshToken.isBlank()) {
            try {
                JwtService.ParsedToken parsedRefresh = jwtService.parseRefresh(refreshToken);
                tokenBlacklist.blacklist(parsedRefresh.jti(), parsedRefresh.expiresAt());
                deviceSessionRegistry.revoke(parsedRefresh.userId(), parsedRefresh.sessionId());
            } catch (BizException ignored) {
                // refresh token 已过期或无效
            }
        }
    }

    public List<SessionResponse> sessions(Long userId, String currentSessionId) {
        return deviceSessionRegistry.list(userId, currentSessionId);
    }

    public void revokeSession(Long userId, String sessionId) {
        DeviceSessionRegistry.SessionInfo session = deviceSessionRegistry.find(sessionId);
        if (session == null || !session.userId().equals(userId)) {
            throw new BizException(ErrorCode.NOT_FOUND, "登录设备不存在");
        }
        deviceSessionRegistry.revoke(userId, sessionId);
    }

    private TokenResponse startSessionAndIssueTokens(User user, String deviceId,
                                                     String deviceName,
                                                     String ip, String userAgent) {
        DeviceSessionRegistry.SessionInfo session = deviceSessionRegistry.create(
                user.getId(), deviceId, deviceName, ip, userAgent);
        return issueTokens(user, session.sessionId());
    }

    private TokenResponse issueTokens(User user, String sessionId) {
        JwtService.TokenPair pair = jwtService.issue(user.getId(), user.getUsername(), sessionId);
        return new TokenResponse(pair.accessToken(), pair.refreshToken(),
                pair.accessTtlSeconds(), "Bearer");
    }
}
