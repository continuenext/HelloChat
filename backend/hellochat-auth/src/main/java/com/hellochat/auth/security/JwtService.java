package com.hellochat.auth.security;

import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.stereotype.Service;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.UUID;

@Service
public class JwtService {

    public static final String TYPE_ACCESS = "access";
    public static final String TYPE_REFRESH = "refresh";
    /**
     * 仅用于 &lt;img&gt; / &lt;a&gt; 等无法携带 Authorization 头的同源文件请求。
     * 不能当 access token 使用，离开文件内容接口没有权限意义。
     */
    public static final String TYPE_MEDIA = "media";

    private final JwtProperties properties;
    private final SecretKey key;

    public JwtService(JwtProperties properties) {
        this.properties = properties;
        byte[] secret = properties.getSecret() == null
                ? new byte[0]
                : properties.getSecret().getBytes(StandardCharsets.UTF_8);
        if (secret.length < 32) {
            throw new IllegalStateException("app.jwt.secret 长度必须至少 32 字节");
        }
        this.key = Keys.hmacShaKeyFor(secret);
    }

    public record TokenPair(String accessToken, String refreshToken, long accessTtlSeconds) {
    }

    public record ParsedToken(Long userId, String username, String jti, Instant expiresAt,
                              String type, String sessionId) {
    }

    public TokenPair issue(Long userId, String username, String sessionId) {
        Instant now = Instant.now();
        Instant accessExpiresAt = now.plusSeconds(properties.getAccessTtlSeconds());
        Instant refreshExpiresAt = now.plusSeconds(properties.getRefreshTtlSeconds());
        String accessToken = buildToken(userId, username, TYPE_ACCESS,
                newJti(), now, accessExpiresAt, sessionId);
        String refreshToken = buildToken(userId, username, TYPE_REFRESH,
                newJti(), now, refreshExpiresAt, sessionId);
        return new TokenPair(accessToken, refreshToken, properties.getAccessTtlSeconds());
    }

    public ParsedToken parseAccess(String token) {
        ParsedToken parsed = parse(token);
        if (!TYPE_ACCESS.equals(parsed.type())) {
            throw new BizException(ErrorCode.TOKEN_INVALID, "令牌类型错误");
        }
        return parsed;
    }

    public ParsedToken parseRefresh(String token) {
        ParsedToken parsed = parse(token);
        if (!TYPE_REFRESH.equals(parsed.type())) {
            throw new BizException(ErrorCode.INVALID_REFRESH_TOKEN, "刷新令牌类型错误");
        }
        return parsed;
    }

    public String issueMedia(Long userId, String username, String sessionId) {
        Instant now = Instant.now();
        Instant expiresAt = now.plusSeconds(properties.getRefreshTtlSeconds());
        return buildToken(userId, username, TYPE_MEDIA, newJti(), now, expiresAt, sessionId);
    }

    public ParsedToken parseMedia(String token) {
        ParsedToken parsed = parse(token);
        if (!TYPE_MEDIA.equals(parsed.type())) {
            throw new BizException(ErrorCode.TOKEN_INVALID, "媒体令牌类型错误");
        }
        return parsed;
    }

    public long mediaTtlSeconds() {
        return Math.max(60, properties.getRefreshTtlSeconds());
    }

    private ParsedToken parse(String token) {
        try {
            Claims claims = Jwts.parser()
                    .requireIssuer(properties.getIssuer())
                    .verifyWith(key)
                    .build()
                    .parseSignedClaims(token)
                    .getPayload();
            if (claims.getSubject() == null || claims.getExpiration() == null) {
                throw new BizException(ErrorCode.TOKEN_INVALID);
            }
            return new ParsedToken(
                    Long.valueOf(claims.getSubject()),
                    claims.get("username", String.class),
                    claims.getId(),
                    claims.getExpiration().toInstant(),
                    claims.get("type", String.class),
                    claims.get("sid", String.class)
            );
        } catch (ExpiredJwtException ex) {
            throw new BizException(ErrorCode.TOKEN_EXPIRED);
        } catch (JwtException | IllegalArgumentException ex) {
            throw new BizException(ErrorCode.TOKEN_INVALID);
        }
    }

    private String buildToken(Long userId, String username, String type, String jti,
                              Instant issuedAt, Instant expiresAt, String sessionId) {
        return Jwts.builder()
                .subject(String.valueOf(userId))
                .claim("username", username)
                .claim("type", type)
                .claim("sid", sessionId)
                .id(jti)
                .issuer(properties.getIssuer())
                .issuedAt(Date.from(issuedAt))
                .expiration(Date.from(expiresAt))
                .signWith(key, Jwts.SIG.HS256)
                .compact();
    }

    private String newJti() {
        return UUID.randomUUID().toString().replace("-", "");
    }
}
