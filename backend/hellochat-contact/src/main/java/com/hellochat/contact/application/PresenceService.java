package com.hellochat.contact.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.event.PresenceChangedEvent;
import com.hellochat.common.event.UserConnectivityEvent;
import com.hellochat.common.exception.BizException;
import com.hellochat.contact.domain.Friend;
import com.hellochat.contact.infrastructure.mapper.FriendMapper;
import com.hellochat.user.application.UserService;
import com.hellochat.user.domain.User;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * 在线状态由 WebSocket 路由键判断在线，用户可选择 ONLINE / BUSY；无连接时展示 OFFLINE。
 */
@Service
public class PresenceService {

    private static final Logger log = LoggerFactory.getLogger(PresenceService.class);
    private static final String ROUTE_PREFIX = "ws:route:";
    private static final String ACTIVE_PREFIX = "presence:active:";
    private static final java.time.Duration ACTIVE_TTL = java.time.Duration.ofSeconds(120);

    private final StringRedisTemplate redisTemplate;
    private final UserService userService;
    private final FriendMapper friendMapper;
    private final ApplicationEventPublisher eventPublisher;

    public PresenceService(StringRedisTemplate redisTemplate,
                           UserService userService,
                           FriendMapper friendMapper,
                           ApplicationEventPublisher eventPublisher) {
        this.redisTemplate = redisTemplate;
        this.userService = userService;
        this.friendMapper = friendMapper;
        this.eventPublisher = eventPublisher;
    }

    public String presenceOf(Long userId) {
        if (!isOnline(userId)) {
            return "OFFLINE";
        }
        User user = userService.findByIdOrNull(userId);
        return user != null && "BUSY".equalsIgnoreCase(user.getPresenceMode()) ? "BUSY" : "ONLINE";
    }

    public boolean isOnline(Long userId) {
        if (userId == null) {
            return false;
        }
        try {
            Long size = redisTemplate.opsForSet().size(ROUTE_PREFIX + userId);
            if (size != null && size > 0) {
                return true;
            }
            // 移动端浏览器切后台会短暂断开 WebSocket；最近 2 分钟内有活跃请求仍视为在线
            return Boolean.TRUE.equals(redisTemplate.hasKey(ACTIVE_PREFIX + userId));
        } catch (Exception ex) {
            log.warn("presence check failed: userId={}, error={}", userId, ex.getMessage());
            return false;
        }
    }

    public void markActive(Long userId) {
        if (userId == null) {
            return;
        }
        try {
            redisTemplate.opsForValue().set(ACTIVE_PREFIX + userId, "1", ACTIVE_TTL);
        } catch (Exception ex) {
            log.warn("presence active write failed: userId={}, error={}", userId, ex.getMessage());
        }
    }

    public User updateMode(Long userId, String mode) {
        User user = userService.updatePresenceMode(userId, mode);
        markActive(userId);
        publishChanged(userId);
        return user;
    }

    @EventListener
    public void onConnectivity(UserConnectivityEvent event) {
        publishChanged(event.userId());
    }

    /**
     * 连接建立/断开或手动状态变化时，通知好友更新状态。
     */
    public void publishChanged(Long userId) {
        try {
            String presence = presenceOf(userId);
            List<Long> recipients = friendMapper.selectList(new LambdaQueryWrapper<Friend>()
                            .eq(Friend::getUserId, userId))
                    .stream()
                    .map(Friend::getFriendId)
                    .toList();
            if (!recipients.isEmpty()) {
                eventPublisher.publishEvent(new PresenceChangedEvent(userId, presence, recipients));
            }
        } catch (Exception ex) {
            log.warn("publish presence failed: userId={}, error={}", userId, ex.getMessage());
        }
    }

    public String normalizeMode(String mode) {
        String value = mode == null ? "" : mode.trim().toUpperCase();
        if (!"ONLINE".equals(value) && !"BUSY".equals(value)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "在线状态只能是 ONLINE 或 BUSY");
        }
        return value;
    }
}
