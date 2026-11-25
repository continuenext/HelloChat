package com.hellochat.auth.security;

import com.hellochat.auth.security.JwtService.ParsedToken;
import com.hellochat.auth.security.JwtService.TokenPair;
import com.hellochat.common.exception.BizException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

class JwtServiceTest {

    private JwtService newService() {
        JwtProperties properties = new JwtProperties();
        properties.setSecret("hellochat-test-secret-at-least-32-bytes-long!");
        properties.setAccessTtlSeconds(60);
        properties.setRefreshTtlSeconds(120);
        return new JwtService(properties);
    }

    @Test
    void issueAndParseAccessToken() {
        JwtService service = newService();
        TokenPair pair = service.issue(1001L, "alice", "sid-test");
        assertNotNull(pair.accessToken());
        assertNotNull(pair.refreshToken());

        ParsedToken parsed = service.parseAccess(pair.accessToken());
        assertEquals(1001L, parsed.userId());
        assertEquals("alice", parsed.username());
        assertEquals(JwtService.TYPE_ACCESS, parsed.type());
        assertNotNull(parsed.jti());
        assertEquals("sid-test", parsed.sessionId());
    }

    @Test
    void refreshTokenCannotBeUsedAsAccessToken() {
        JwtService service = newService();
        TokenPair pair = service.issue(1001L, "alice", "sid-test");
        assertThrows(BizException.class, () -> service.parseAccess(pair.refreshToken()));
    }

    @Test
    void mediaTokenHasItsOwnType() {
        JwtService service = newService();
        TokenPair pair = service.issue(1001L, "alice", "sid-test");
        String media = service.issueMedia(1001L, "alice", "sid-test");

        ParsedToken parsed = service.parseMedia(media);
        assertEquals(JwtService.TYPE_MEDIA, parsed.type());
        assertEquals("sid-test", parsed.sessionId());
        assertThrows(BizException.class, () -> service.parseAccess(media));
        assertThrows(BizException.class, () -> service.parseMedia(pair.accessToken()));
    }

    @Test
    void rejectsTamperedToken() {
        JwtService service = newService();
        TokenPair pair = service.issue(1001L, "alice", "sid-test");
        String tampered = pair.accessToken().substring(0, pair.accessToken().length() - 3) + "abc";
        assertThrows(BizException.class, () -> service.parseAccess(tampered));
    }
}
