package com.hellochat.group.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.event.NotificationEvent;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.moderation.ContentModerationService;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.contact.application.ContactService;
import com.hellochat.group.api.dto.AddGroupMembersRequest;
import com.hellochat.group.api.dto.CreateGroupRequest;
import com.hellochat.group.api.dto.GroupDetailResponse;
import com.hellochat.group.api.dto.GroupMemberResponse;
import com.hellochat.group.api.dto.GroupResponse;
import com.hellochat.group.api.dto.UpdateGroupRequest;
import com.hellochat.group.domain.Group;
import com.hellochat.group.domain.GroupMember;
import com.hellochat.group.infrastructure.mapper.GroupMapper;
import com.hellochat.group.infrastructure.mapper.GroupMemberMapper;
import com.hellochat.message.application.ConversationService;
import com.hellochat.message.domain.Conversation;
import com.hellochat.user.application.UserService;
import com.hellochat.user.domain.User;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

@Service
public class GroupService {

    private final GroupMapper groupMapper;
    private final GroupMemberMapper groupMemberMapper;
    private final UserService userService;
    private final ContactService contactService;
    private final ConversationService conversationService;
    private final ApplicationEventPublisher eventPublisher;
    private final RateLimitService rateLimitService;
    private final ContentModerationService moderationService;

    public GroupService(GroupMapper groupMapper,
                        GroupMemberMapper groupMemberMapper,
                        UserService userService,
                        ContactService contactService,
                        ConversationService conversationService,
                        ApplicationEventPublisher eventPublisher,
                        RateLimitService rateLimitService,
                        ContentModerationService moderationService) {
        this.groupMapper = groupMapper;
        this.groupMemberMapper = groupMemberMapper;
        this.userService = userService;
        this.contactService = contactService;
        this.conversationService = conversationService;
        this.eventPublisher = eventPublisher;
        this.rateLimitService = rateLimitService;
        this.moderationService = moderationService;
    }

    @Transactional
    public GroupDetailResponse create(Long ownerId, CreateGroupRequest request) {
        String name = request.name().trim();
        if (name.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "群名称不能为空");
        }
        moderationService.check(name);
        List<Long> invited = request.memberIds().stream()
                .filter(Objects::nonNull)
                .filter(id -> !id.equals(ownerId))
                .distinct()
                .toList();
        if (invited.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "至少邀请一位成员");
        }
        if (invited.size() > 100) {
            throw new BizException(ErrorCode.BAD_REQUEST, "群成员不能超过 100 人");
        }
        for (Long memberId : invited) {
            userService.findById(memberId);
            if (!contactService.isFriend(ownerId, memberId)) {
                throw new BizException(ErrorCode.FORBIDDEN, "只能邀请好友加入群聊");
            }
        }
        rateLimitService.check("rl:group_create:" + ownerId, 20, Duration.ofHours(1));

        Conversation conversation = conversationService.createGroupConversation(ownerId, name, invited);
        Group group = new Group();
        group.setConversationId(conversation.getId());
        group.setName(name);
        group.setOwnerId(ownerId);
        group.setNotice("暂无群公告");
        group.setCreatedAt(LocalDateTime.now());
        group.setUpdatedAt(LocalDateTime.now());
        groupMapper.insert(group);

        addMemberRow(group.getId(), ownerId, GroupMember.ROLE_OWNER);
        for (Long memberId : invited) {
            addMemberRow(group.getId(), memberId, GroupMember.ROLE_MEMBER);
            publish(new NotificationEvent(memberId, NotificationEvent.GROUP_INVITE,
                    "群聊邀请", "你已被邀请加入群聊「" + name + "」", String.valueOf(group.getId())));
        }
        return detail(group, ownerId);
    }

    public List<GroupResponse> list(Long userId) {
        List<GroupMember> memberships = groupMemberMapper.selectList(
                new LambdaQueryWrapper<GroupMember>().eq(GroupMember::getUserId, userId));
        return memberships.stream()
                .map(member -> groupMapper.selectById(member.getGroupId()))
                .filter(Objects::nonNull)
                .sorted(Comparator.comparing(Group::getUpdatedAt,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .map(group -> toGroupResponse(group, roleOf(group.getId(), userId)))
                .toList();
    }

    public GroupDetailResponse get(Long groupId, Long userId) {
        Group group = requireGroup(groupId);
        return detail(group, userId);
    }

    public GroupDetailResponse getByConversation(Long conversationId, Long userId) {
        Group group = groupMapper.selectOne(
                new LambdaQueryWrapper<Group>().eq(Group::getConversationId, conversationId));
        if (group == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "群组不存在");
        }
        return detail(group, userId);
    }

    @Transactional
    public GroupDetailResponse update(Long groupId, Long userId, UpdateGroupRequest request) {
        Group group = requireGroup(groupId);
        GroupMember operator = requireMember(groupId, userId);
        requireManage(operator);

        boolean changed = false;
        if (request.name() != null) {
            String name = request.name().trim();
            if (name.isEmpty()) {
                throw new BizException(ErrorCode.BAD_REQUEST, "群名称不能为空");
            }
            moderationService.check(name);
            group.setName(name);
            conversationService.updateName(group.getConversationId(), name);
            changed = true;
        }
        if (request.notice() != null) {
            moderationService.check(request.notice());
            group.setNotice(request.notice().trim());
            changed = true;
        }
        if (changed) {
            group.setUpdatedAt(LocalDateTime.now());
            groupMapper.updateById(group);
        }
        return detail(group, userId);
    }

    @Transactional
    public GroupDetailResponse addMembers(Long groupId, Long operatorId, AddGroupMembersRequest request) {
        Group group = requireGroup(groupId);
        GroupMember operator = requireMember(groupId, operatorId);
        requireManage(operator);

        Set<Long> existing = new HashSet<>(memberIds(groupId));
        List<Long> toAdd = request.memberIds().stream()
                .filter(Objects::nonNull)
                .distinct()
                .filter(id -> !existing.contains(id))
                .toList();
        if (toAdd.isEmpty()) {
            return detail(group, operatorId);
        }
        rateLimitService.check("rl:group_invite:" + operatorId, 30, Duration.ofHours(1));
        for (Long memberId : toAdd) {
            userService.findById(memberId);
            if (!contactService.isFriend(operatorId, memberId)) {
                throw new BizException(ErrorCode.FORBIDDEN, "只能邀请好友加入群聊");
            }
        }

        conversationService.addMembers(group.getConversationId(), toAdd);
        for (Long memberId : toAdd) {
            addMemberRow(groupId, memberId, GroupMember.ROLE_MEMBER);
            publish(new NotificationEvent(memberId, NotificationEvent.GROUP_INVITE,
                    "群聊邀请", "你已被邀请加入群聊「" + group.getName() + "」", String.valueOf(groupId)));
        }
        return detail(group, operatorId);
    }

    @Transactional
    public void removeMember(Long groupId, Long operatorId, Long targetUserId) {
        Group group = requireGroup(groupId);
        GroupMember operator = requireMember(groupId, operatorId);
        GroupMember target = groupMemberMapper.selectOne(new LambdaQueryWrapper<GroupMember>()
                .eq(GroupMember::getGroupId, groupId)
                .eq(GroupMember::getUserId, targetUserId));
        if (target == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "该用户不是群成员");
        }

        boolean self = operatorId.equals(targetUserId);
        if (self) {
            if (GroupMember.ROLE_OWNER.equals(operator.getRole())) {
                throw new BizException(ErrorCode.FORBIDDEN, "群主暂不能退群（M3 支持转让）");
            }
        } else {
            requireManage(operator);
            if (GroupMember.ROLE_OWNER.equals(target.getRole())) {
                throw new BizException(ErrorCode.FORBIDDEN, "不能移除群主");
            }
            if (GroupMember.ROLE_ADMIN.equals(operator.getRole())
                    && GroupMember.ROLE_ADMIN.equals(target.getRole())) {
                throw new BizException(ErrorCode.FORBIDDEN, "管理员不能移除其他管理员");
            }
        }

        groupMemberMapper.deleteById(target.getId());
        conversationService.removeMember(group.getConversationId(), targetUserId);
        if (!self) {
            publish(new NotificationEvent(targetUserId, NotificationEvent.GROUP_REMOVED,
                    "群聊通知", "你已被移出群聊「" + group.getName() + "」", String.valueOf(groupId)));
        }
    }

    @Transactional
    public GroupDetailResponse setRole(Long groupId, Long operatorId, Long targetUserId, String role) {
        Group group = requireGroup(groupId);
        GroupMember operator = requireMember(groupId, operatorId);
        if (!GroupMember.ROLE_OWNER.equals(operator.getRole())) {
            throw new BizException(ErrorCode.FORBIDDEN, "只有群主可以设置管理员");
        }
        if (operatorId.equals(targetUserId)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "不能修改群主自己的角色");
        }
        String normalized = role == null ? "" : role.trim().toUpperCase();
        if (!GroupMember.ROLE_ADMIN.equals(normalized) && !GroupMember.ROLE_MEMBER.equals(normalized)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "role 只能是 ADMIN 或 MEMBER");
        }
        GroupMember target = groupMemberMapper.selectOne(new LambdaQueryWrapper<GroupMember>()
                .eq(GroupMember::getGroupId, groupId)
                .eq(GroupMember::getUserId, targetUserId));
        if (target == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "该用户不是群成员");
        }
        target.setRole(normalized);
        groupMemberMapper.updateById(target);
        return detail(group, operatorId);
    }

    private GroupDetailResponse detail(Group group, Long userId) {
        GroupMember me = requireMember(group.getId(), userId);
        List<GroupMember> members = groupMemberMapper.selectList(new LambdaQueryWrapper<GroupMember>()
                .eq(GroupMember::getGroupId, group.getId())
                .orderByAsc(GroupMember::getCreatedAt));
        List<GroupMemberResponse> memberResponses = members.stream()
                .map(this::toMemberResponse)
                .toList();
        return new GroupDetailResponse(
                group.getId(),
                group.getConversationId(),
                group.getName(),
                group.getAvatarUrl(),
                group.getOwnerId(),
                group.getNotice(),
                memberResponses.size(),
                me.getRole(),
                memberResponses,
                group.getCreatedAt() == null ? null : group.getCreatedAt().toString()
        );
    }

    private GroupResponse toGroupResponse(Group group, String myRole) {
        Long count = groupMemberMapper.selectCount(new LambdaQueryWrapper<GroupMember>()
                .eq(GroupMember::getGroupId, group.getId()));
        return new GroupResponse(
                group.getId(),
                group.getConversationId(),
                group.getName(),
                group.getAvatarUrl(),
                group.getOwnerId(),
                group.getNotice(),
                count == null ? 0 : count,
                myRole,
                group.getCreatedAt() == null ? null : group.getCreatedAt().toString()
        );
    }

    private GroupMemberResponse toMemberResponse(GroupMember member) {
        User user = userService.findById(member.getUserId());
        return new GroupMemberResponse(
                user.getId(),
                user.getUsername(),
                user.getNickname(),
                user.getAvatarUrl(),
                member.getRole(),
                member.getCreatedAt() == null ? null : member.getCreatedAt().toString()
        );
    }

    private Group requireGroup(Long groupId) {
        Group group = groupMapper.selectById(groupId);
        if (group == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "群组不存在");
        }
        return group;
    }

    private GroupMember requireMember(Long groupId, Long userId) {
        GroupMember member = groupMemberMapper.selectOne(new LambdaQueryWrapper<GroupMember>()
                .eq(GroupMember::getGroupId, groupId)
                .eq(GroupMember::getUserId, userId));
        if (member == null) {
            throw new BizException(ErrorCode.FORBIDDEN, "你不在该群组中");
        }
        return member;
    }

    private void requireManage(GroupMember member) {
        if (!GroupMember.ROLE_OWNER.equals(member.getRole())
                && !GroupMember.ROLE_ADMIN.equals(member.getRole())) {
            throw new BizException(ErrorCode.FORBIDDEN, "需要群主或管理员权限");
        }
    }

    private void addMemberRow(Long groupId, Long userId, String role) {
        GroupMember member = new GroupMember();
        member.setGroupId(groupId);
        member.setUserId(userId);
        member.setRole(role);
        member.setCreatedAt(LocalDateTime.now());
        groupMemberMapper.insert(member);
    }

    private String roleOf(Long groupId, Long userId) {
        GroupMember member = groupMemberMapper.selectOne(new LambdaQueryWrapper<GroupMember>()
                .eq(GroupMember::getGroupId, groupId)
                .eq(GroupMember::getUserId, userId));
        return member == null ? GroupMember.ROLE_MEMBER : member.getRole();
    }

    private List<Long> memberIds(Long groupId) {
        return groupMemberMapper.selectList(new LambdaQueryWrapper<GroupMember>()
                        .eq(GroupMember::getGroupId, groupId))
                .stream()
                .map(GroupMember::getUserId)
                .toList();
    }

    private void publish(NotificationEvent event) {
        eventPublisher.publishEvent(event);
    }
}
