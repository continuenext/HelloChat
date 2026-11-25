package com.hellochat.message.api;

import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import com.hellochat.message.api.dto.FavoriteResponse;
import com.hellochat.message.application.MessageService;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/favorites")
public class FavoriteController {

    private final MessageService messageService;

    public FavoriteController(MessageService messageService) {
        this.messageService = messageService;
    }

    @GetMapping
    public ApiResponse<List<FavoriteResponse>> favorites(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(value = "limit", defaultValue = "50") int limit) {
        return ApiResponse.ok(messageService.favorites(requireId(principal), limit));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long favoriteId) {
        messageService.deleteFavorite(requireId(principal), favoriteId);
        return ApiResponse.ok();
    }

    private Long requireId(UserPrincipal principal) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return principal.id();
    }
}
