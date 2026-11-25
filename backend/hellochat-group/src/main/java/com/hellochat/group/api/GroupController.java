package com.hellochat.group.api;

import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import com.hellochat.group.api.dto.AddGroupMembersRequest;
import com.hellochat.group.api.dto.CreateGroupInviteRequest;
import com.hellochat.group.api.dto.CreateGroupRequest;
import com.hellochat.group.api.dto.GroupDetailResponse;
import com.hellochat.group.api.dto.GroupInvitePreviewResponse;
import com.hellochat.group.api.dto.GroupInviteResponse;
import com.hellochat.group.api.dto.GroupJoinRequestResponse;
import com.hellochat.group.api.dto.GroupJoinResult;
import com.hellochat.group.api.dto.GroupResponse;
import com.hellochat.group.api.dto.JoinGroupRequest;
import com.hellochat.group.api.dto.MuteMemberRequest;
import com.hellochat.group.api.dto.SetRoleRequest;
import com.hellochat.group.api.dto.TransferOwnerRequest;
import com.hellochat.group.api.dto.UpdateGroupRequest;
import com.hellochat.group.application.GroupService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/groups")
public class GroupController {

    private final GroupService groupService;

    public GroupController(GroupService groupService) {
        this.groupService = groupService;
    }

    @PostMapping
    public ApiResponse<GroupDetailResponse> create(@AuthenticationPrincipal UserPrincipal principal,
                                                   @Valid @RequestBody CreateGroupRequest request) {
        return ApiResponse.ok(groupService.create(requireId(principal), request));
    }

    @GetMapping
    public ApiResponse<List<GroupResponse>> list(@AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(groupService.list(requireId(principal)));
    }

    @GetMapping("/{id}")
    public ApiResponse<GroupDetailResponse> get(@AuthenticationPrincipal UserPrincipal principal,
                                                @PathVariable("id") Long groupId) {
        return ApiResponse.ok(groupService.get(groupId, requireId(principal)));
    }

    @GetMapping("/conversation/{conversationId}")
    public ApiResponse<GroupDetailResponse> getByConversation(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("conversationId") Long conversationId) {
        return ApiResponse.ok(groupService.getByConversation(conversationId, requireId(principal)));
    }

    @PatchMapping("/{id}")
    public ApiResponse<GroupDetailResponse> update(@AuthenticationPrincipal UserPrincipal principal,
                                                   @PathVariable("id") Long groupId,
                                                   @Valid @RequestBody UpdateGroupRequest request) {
        return ApiResponse.ok(groupService.update(groupId, requireId(principal), request));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> dissolve(@AuthenticationPrincipal UserPrincipal principal,
                                      @PathVariable("id") Long groupId) {
        groupService.dissolve(groupId, requireId(principal));
        return ApiResponse.ok();
    }

    @PatchMapping("/{id}/owner")
    public ApiResponse<GroupDetailResponse> transferOwner(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long groupId,
            @Valid @RequestBody TransferOwnerRequest request) {
        return ApiResponse.ok(groupService.transferOwner(
                groupId, requireId(principal), request.userId()));
    }

    @PostMapping("/{id}/invites")
    public ApiResponse<GroupInviteResponse> createInvite(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long groupId,
            @Valid @RequestBody(required = false) CreateGroupInviteRequest request) {
        return ApiResponse.ok(groupService.createInvite(groupId, requireId(principal),
                request == null ? new CreateGroupInviteRequest(168, 100) : request));
    }

    @GetMapping("/invites/{code}")
    public ApiResponse<GroupInvitePreviewResponse> previewInvite(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("code") String code) {
        return ApiResponse.ok(groupService.previewInvite(code, requireId(principal)));
    }

    @PostMapping("/invites/{code}/join")
    public ApiResponse<GroupJoinResult> joinByInvite(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("code") String code,
            @Valid @RequestBody(required = false) JoinGroupRequest request) {
        return ApiResponse.ok(groupService.joinByInvite(code, requireId(principal), request));
    }

    @PostMapping("/{id}/join-requests")
    public ApiResponse<GroupJoinResult> requestJoin(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long groupId,
            @Valid @RequestBody(required = false) JoinGroupRequest request) {
        return ApiResponse.ok(groupService.requestJoin(groupId, requireId(principal), request));
    }

    @GetMapping("/{id}/join-requests")
    public ApiResponse<List<GroupJoinRequestResponse>> listJoinRequests(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long groupId) {
        return ApiResponse.ok(groupService.listJoinRequests(groupId, requireId(principal)));
    }

    @PostMapping("/{id}/join-requests/{requestId}/approve")
    public ApiResponse<GroupJoinResult> approveJoin(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long groupId,
            @PathVariable("requestId") Long requestId) {
        return ApiResponse.ok(groupService.approveJoin(groupId, requestId, requireId(principal)));
    }

    @PostMapping("/{id}/join-requests/{requestId}/reject")
    public ApiResponse<GroupJoinResult> rejectJoin(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long groupId,
            @PathVariable("requestId") Long requestId) {
        return ApiResponse.ok(groupService.rejectJoin(groupId, requestId, requireId(principal)));
    }

    @PostMapping("/{id}/members/{userId}/mute")
    public ApiResponse<GroupDetailResponse> muteMember(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long groupId,
            @PathVariable("userId") Long userId,
            @Valid @RequestBody MuteMemberRequest request) {
        return ApiResponse.ok(groupService.muteMember(
                groupId, requireId(principal), userId, request.durationSeconds()));
    }

    @DeleteMapping("/{id}/members/{userId}/mute")
    public ApiResponse<GroupDetailResponse> unmuteMember(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long groupId,
            @PathVariable("userId") Long userId) {
        return ApiResponse.ok(groupService.unmuteMember(groupId, requireId(principal), userId));
    }

    @PostMapping("/{id}/members")
    public ApiResponse<GroupDetailResponse> addMembers(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long groupId,
            @Valid @RequestBody AddGroupMembersRequest request) {
        return ApiResponse.ok(groupService.addMembers(groupId, requireId(principal), request));
    }

    @DeleteMapping("/{id}/members/{userId}")
    public ApiResponse<Void> removeMember(@AuthenticationPrincipal UserPrincipal principal,
                                          @PathVariable("id") Long groupId,
                                          @PathVariable("userId") Long userId) {
        groupService.removeMember(groupId, requireId(principal), userId);
        return ApiResponse.ok();
    }

    @PatchMapping("/{id}/members/{userId}/role")
    public ApiResponse<GroupDetailResponse> setRole(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long groupId,
            @PathVariable("userId") Long userId,
            @Valid @RequestBody SetRoleRequest request) {
        return ApiResponse.ok(groupService.setRole(
                groupId, requireId(principal), userId, request.role()));
    }

    private Long requireId(UserPrincipal principal) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return principal.id();
    }
}
