package com.hellochat.contact.api;

import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import com.hellochat.contact.api.dto.BlacklistResponse;
import com.hellochat.contact.api.dto.FriendRequestResponse;
import com.hellochat.contact.api.dto.FriendResponse;
import com.hellochat.contact.api.dto.SendFriendRequest;
import com.hellochat.contact.application.ContactService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1")
public class ContactController {

    private final ContactService contactService;

    public ContactController(ContactService contactService) {
        this.contactService = contactService;
    }

    @PostMapping("/friends/requests")
    public ApiResponse<Void> sendRequest(@AuthenticationPrincipal UserPrincipal principal,
                                         @Valid @RequestBody SendFriendRequest request) {
        contactService.sendRequest(requireId(principal), request.toUserId(), request.message());
        return ApiResponse.ok();
    }

    @GetMapping("/friends/requests")
    public ApiResponse<List<FriendRequestResponse>> incomingRequests(
            @AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(contactService.listIncomingRequests(requireId(principal)));
    }

    @PostMapping("/friends/requests/{id}/accept")
    public ApiResponse<Void> accept(@AuthenticationPrincipal UserPrincipal principal,
                                    @PathVariable("id") Long requestId) {
        contactService.acceptRequest(requireId(principal), requestId);
        return ApiResponse.ok();
    }

    @PostMapping("/friends/requests/{id}/reject")
    public ApiResponse<Void> reject(@AuthenticationPrincipal UserPrincipal principal,
                                    @PathVariable("id") Long requestId) {
        contactService.rejectRequest(requireId(principal), requestId);
        return ApiResponse.ok();
    }

    @GetMapping("/friends")
    public ApiResponse<List<FriendResponse>> friends(@AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(contactService.listFriends(requireId(principal)));
    }

    @DeleteMapping("/friends/{friendUserId}")
    public ApiResponse<Void> deleteFriend(@AuthenticationPrincipal UserPrincipal principal,
                                          @PathVariable("friendUserId") Long friendUserId) {
        contactService.deleteFriend(requireId(principal), friendUserId);
        return ApiResponse.ok();
    }

    @GetMapping("/blacklist")
    public ApiResponse<List<BlacklistResponse>> blacklist(@AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(contactService.listBlacklist(requireId(principal)));
    }

    @PostMapping("/blacklist/{userId}")
    public ApiResponse<Void> block(@AuthenticationPrincipal UserPrincipal principal,
                                   @PathVariable("userId") Long userId) {
        contactService.block(requireId(principal), userId);
        return ApiResponse.ok();
    }

    @DeleteMapping("/blacklist/{userId}")
    public ApiResponse<Void> unblock(@AuthenticationPrincipal UserPrincipal principal,
                                     @PathVariable("userId") Long userId) {
        contactService.unblock(requireId(principal), userId);
        return ApiResponse.ok();
    }

    private Long requireId(UserPrincipal principal) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return principal.id();
    }
}
