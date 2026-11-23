package com.hellochat.notify.api;

import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import com.hellochat.notify.api.dto.NotificationResponse;
import com.hellochat.notify.api.dto.UnreadCountResponse;
import com.hellochat.notify.application.NotificationService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/notifications")
public class NotificationController {

    private final NotificationService notificationService;

    public NotificationController(NotificationService notificationService) {
        this.notificationService = notificationService;
    }

    @GetMapping
    public ApiResponse<List<NotificationResponse>> list(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(value = "limit", defaultValue = "50") int limit) {
        return ApiResponse.ok(notificationService.list(requireId(principal), limit));
    }

    @GetMapping("/unread-count")
    public ApiResponse<UnreadCountResponse> unreadCount(
            @AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(new UnreadCountResponse(
                notificationService.unreadCount(requireId(principal))));
    }

    @PostMapping("/{id}/read")
    public ApiResponse<Void> markRead(@AuthenticationPrincipal UserPrincipal principal,
                                      @PathVariable("id") Long notificationId) {
        notificationService.markRead(requireId(principal), notificationId);
        return ApiResponse.ok();
    }

    @PostMapping("/read-all")
    public ApiResponse<Void> markAllRead(@AuthenticationPrincipal UserPrincipal principal) {
        notificationService.markAllRead(requireId(principal));
        return ApiResponse.ok();
    }

    private Long requireId(UserPrincipal principal) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return principal.id();
    }
}
