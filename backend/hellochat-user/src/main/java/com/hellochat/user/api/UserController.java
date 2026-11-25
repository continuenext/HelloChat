package com.hellochat.user.api;

import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.common.security.UserPrincipal;
import com.hellochat.user.api.dto.UpdatePresenceRequest;
import com.hellochat.user.api.dto.UpdateProfileRequest;
import com.hellochat.user.api.dto.UserProfileResponse;
import com.hellochat.user.application.UserService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.util.List;

@RestController
@RequestMapping("/api/v1/users")
public class UserController {

    private final UserService userService;
    private final RateLimitService rateLimitService;

    public UserController(UserService userService, RateLimitService rateLimitService) {
        this.userService = userService;
        this.rateLimitService = rateLimitService;
    }

    @GetMapping("/me")
    public ApiResponse<UserProfileResponse> me(@AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(UserProfileResponse.from(userService.findById(requireId(principal))));
    }

    @GetMapping("/search")
    public ApiResponse<List<UserProfileResponse>> search(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam("keyword") String keyword) {
        Long selfId = requireId(principal);
        rateLimitService.check("rl:search:" + selfId, 60, Duration.ofMinutes(1));
        List<UserProfileResponse> users = userService.search(keyword).stream()
                .filter(user -> !user.getId().equals(selfId))
                .map(UserProfileResponse::from)
                .toList();
        return ApiResponse.ok(users);
    }

    @PatchMapping("/me")
    public ApiResponse<UserProfileResponse> update(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody UpdateProfileRequest request) {
        return ApiResponse.ok(UserProfileResponse.from(
                userService.updateProfile(requireId(principal), request)));
    }

    @PatchMapping("/me/presence")
    public ApiResponse<UserProfileResponse> updatePresence(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody UpdatePresenceRequest request) {
        return ApiResponse.ok(UserProfileResponse.from(
                userService.updatePresenceMode(requireId(principal), request.mode())));
    }

    private Long requireId(UserPrincipal principal) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return principal.id();
    }
}
