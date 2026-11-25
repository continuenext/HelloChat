package com.hellochat.contact.api;

import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import com.hellochat.contact.api.dto.BlacklistResponse;
import com.hellochat.contact.api.dto.CreateFriendTagRequest;
import com.hellochat.contact.api.dto.FriendRequestResponse;
import com.hellochat.contact.api.dto.FriendResponse;
import com.hellochat.contact.api.dto.FriendTagResponse;
import com.hellochat.contact.api.dto.SendFriendRequest;
import com.hellochat.contact.api.dto.SetFriendTagsRequest;
import com.hellochat.contact.api.dto.UpdateFriendRequest;
import com.hellochat.contact.application.ContactService;
import com.hellochat.user.api.dto.UpdatePresenceRequest;
import com.hellochat.user.api.dto.UserProfileResponse;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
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

    @PatchMapping("/friends/{friendUserId}")
    public ApiResponse<Void> updateFriend(@AuthenticationPrincipal UserPrincipal principal,
                                          @PathVariable("friendUserId") Long friendUserId,
                                          @Valid @RequestBody UpdateFriendRequest request) {
        contactService.updateFriend(requireId(principal), friendUserId, request);
        return ApiResponse.ok();
    }

    @DeleteMapping("/friends/{friendUserId}")
    public ApiResponse<Void> deleteFriend(@AuthenticationPrincipal UserPrincipal principal,
                                          @PathVariable("friendUserId") Long friendUserId) {
        contactService.deleteFriend(requireId(principal), friendUserId);
        return ApiResponse.ok();
    }

    @GetMapping("/friend-tags")
    public ApiResponse<List<FriendTagResponse>> tags(@AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(contactService.listTags(requireId(principal)));
    }

    @PostMapping("/friend-tags")
    public ApiResponse<FriendTagResponse> createTag(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody CreateFriendTagRequest request) {
        return ApiResponse.ok(contactService.createTag(requireId(principal), request));
    }

    @DeleteMapping("/friend-tags/{tagId}")
    public ApiResponse<Void> deleteTag(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("tagId") Long tagId) {
        contactService.deleteTag(requireId(principal), tagId);
        return ApiResponse.ok();
    }

    @PutMapping("/friends/{friendUserId}/tags")
    public ApiResponse<Void> setFriendTags(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("friendUserId") Long friendUserId,
            @Valid @RequestBody SetFriendTagsRequest request) {
        contactService.setFriendTags(requireId(principal), friendUserId, request.tagIds());
        return ApiResponse.ok();
    }

    @PostMapping("/presence/ping")
    public ApiResponse<Void> presencePing(@AuthenticationPrincipal UserPrincipal principal) {
        contactService.markActive(requireId(principal));
        return ApiResponse.ok();
    }

    @PatchMapping("/presence")
    public ApiResponse<UserProfileResponse> updatePresence(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody UpdatePresenceRequest request) {
        return ApiResponse.ok(UserProfileResponse.from(
                contactService.updatePresence(requireId(principal), request.mode())));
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
