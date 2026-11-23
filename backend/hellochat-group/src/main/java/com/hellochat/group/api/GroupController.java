package com.hellochat.group.api;

import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import com.hellochat.group.api.dto.AddGroupMembersRequest;
import com.hellochat.group.api.dto.CreateGroupRequest;
import com.hellochat.group.api.dto.GroupDetailResponse;
import com.hellochat.group.api.dto.GroupResponse;
import com.hellochat.group.api.dto.SetRoleRequest;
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
