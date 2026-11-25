package com.hellochat.group.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.MultiFormatWriter;
import com.google.zxing.client.j2se.MatrixToImageWriter;
import com.google.zxing.common.BitMatrix;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.event.NotificationEvent;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.moderation.ContentModerationService;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.contact.application.ContactService;
import com.hellochat.group.api.dto.AddGroupMembersRequest;
import com.hellochat.group.api.dto.CreateGroupInviteRequest;
import com.hellochat.group.api.dto.CreateGroupRequest;
import com.hellochat.group.api.dto.GroupDetailResponse;
import com.hellochat.group.api.dto.GroupInvitePreviewResponse;
import com.hellochat.group.api.dto.GroupInviteResponse;
import com.hellochat.group.api.dto.GroupJoinRequestResponse;
import com.hellochat.group.api.dto.GroupJoinResult;
import com.hellochat.group.api.dto.GroupMemberResponse;
import com.hellochat.group.api.dto.GroupResponse;
import com.hellochat.group.api.dto.JoinGroupRequest;
import com.hellochat.group.api.dto.UpdateGroupRequest;
import com.hellochat.group.domain.Group;
import com.hellochat.group.domain.GroupInvite;
import com.hellochat.group.domain.GroupJoinRequest;
import com.hellochat.group.domain.GroupMember;
import com.hellochat.group.infrastructure.mapper.GroupInviteMapper;
import com.hellochat.group.infrastructure.mapper.GroupJoinRequestMapper;
import com.hellochat.group.infrastructure.mapper.GroupMapper;
import com.hellochat.group.infrastructure.mapper.GroupMemberMapper;
import com.hellochat.message.application.ConversationService;
import com.hellochat.message.domain.Conversation;
import com.hellochat.user.application.UserService;
import com.hellochat.user.domain.User;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.imageio.ImageIO;
import java.io.ByteArrayOutputStream;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Base64;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

@Service
public class GroupService {

    public static final String JOIN_FREE = "FREE";
    public static final String JOIN_APPROVAL = "APPROVAL";
    private static final int MAX_MEMBERS_LIMIT = 500;
    private static final String CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final GroupMapper groupMapper;
    private final GroupMemberMapper groupMemberMapper;
    private final GroupJoinRequestMapper joinRequestMapper;
    private final GroupInviteMapper inviteMapper;
    private final UserService userService;
    private final ContactService contactService;
    private final ConversationService conversationService;
    private final ApplicationEventPublisher eventPublisher;
    private final RateLimitService rateLimitService;
    private final ContentModerationService moderationService;
    private final String inviteBaseUrl;
    private final int defaultMaxMembers;

    public GroupService(GroupMapper groupMapper,
                        GroupMemberMapper groupMemberMapper,
                        GroupJoinRequestMapper joinRequestMapper,
                        GroupInviteMapper inviteMapper,
                        UserService userService,
                        ContactService contactService,
                        ConversationService conversationService,
                        ApplicationEventPublisher eventPublisher,
                        RateLimitService rateLimitService,
                        ContentModerationService moderationService,
                        @Value("${app.group.invite-base-url:http://117.72.45.170/hellochat/}") String inviteBaseUrl,
                        @Value("${app.group.default-max-members:100}") int defaultMaxMembers) {
        this.groupMapper = groupMapper;
        this.groupMemberMapper = groupMemberMapper;
        this.joinRequestMapper = joinRequestMapper;
        this.inviteMapper = inviteMapper;
        this.userService = userService;
        this.contactService = contactService;
        this.conversationService = conversationService;
        this.eventPublisher = eventPublisher;
        this.rateLimitService = rateLimitService;
        this.moderationService = moderationService;
        this.inviteBaseUrl = inviteBaseUrl;
        this.defaultMaxMembers = Math.max(2, Math.min(MAX_MEMBERS_LIMIT, defaultMaxMembers));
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
        if (invited.size() + 1 > defaultMaxMembers) {
            throw new BizException(ErrorCode.BAD_REQUEST, "群成员不能超过 " + defaultMaxMembers + " 人");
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
        group.setJoinMode(normalizeJoinMode(request.joinMode()));
        group.setMuteAll(0);
        group.setMaxMembers(defaultMaxMembers);
        group.setCreatedAt(LocalDateTime.now());
        group.setUpdatedAt(LocalDateTime.now());
        groupMapper.insert(group);

        addMemberRow(group.getId(), ownerId, GroupMember.ROLE_OWNER);
        conversationService.setMemberRole(conversation.getId(), ownerId, GroupMember.ROLE_OWNER);
        for (Long memberId : invited) {
            addMemberRow(group.getId(), memberId, GroupMember.ROLE_MEMBER);
            conversationService.setMemberRole(conversation.getId(), memberId, GroupMember.ROLE_MEMBER);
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
        if (request.joinMode() != null) {
            group.setJoinMode(normalizeJoinMode(request.joinMode()));
            changed = true;
        }
        if (request.muteAll() != null) {
            group.setMuteAll(request.muteAll() ? 1 : 0);
            conversationService.setMuteAll(group.getConversationId(), request.muteAll());
            notifyMembers(group, NotificationEvent.GROUP_MUTE_ALL, "群禁言",
                    actorName(userId) + (request.muteAll() ? " 开启了全员禁言" : " 关闭了全员禁言"));
            changed = true;
        }
        if (request.avatarUrl() != null) {
            String avatarUrl = request.avatarUrl().trim();
            if (!avatarUrl.isEmpty()
                    && !avatarUrl.startsWith("/api/v1/files/content?key=avatars")) {
                throw new BizException(ErrorCode.BAD_REQUEST, "群头像地址不合法");
            }
            group.setAvatarUrl(avatarUrl.isEmpty() ? null : avatarUrl);
            changed = true;
        }
        if (request.maxMembers() != null) {
            if (!GroupMember.ROLE_OWNER.equals(operator.getRole())) {
                throw new BizException(ErrorCode.FORBIDDEN, "只有群主可以修改群成员上限");
            }
            Long currentCount = groupMemberMapper.selectCount(
                    new LambdaQueryWrapper<GroupMember>()
                            .eq(GroupMember::getGroupId, group.getId()));
            long current = currentCount == null ? 0 : currentCount;
            if (request.maxMembers() < current) {
                throw new BizException(ErrorCode.BAD_REQUEST,
                        "群成员上限不能小于当前成员数 " + current);
            }
            group.setMaxMembers(Math.min(MAX_MEMBERS_LIMIT, request.maxMembers()));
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
        ensureCapacity(groupId, toAdd.size());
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
            conversationService.setMemberRole(group.getConversationId(), memberId, GroupMember.ROLE_MEMBER);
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
    public GroupDetailResponse transferOwner(Long groupId, Long operatorId, Long targetUserId) {
        Group group = requireGroup(groupId);
        GroupMember operator = requireMember(groupId, operatorId);
        if (!GroupMember.ROLE_OWNER.equals(operator.getRole())) {
            throw new BizException(ErrorCode.FORBIDDEN, "只有群主可以转让群主");
        }
        if (operatorId.equals(targetUserId)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "新群主不能是自己");
        }
        GroupMember target = requireMember(groupId, targetUserId);
        target.setRole(GroupMember.ROLE_OWNER);
        operator.setRole(GroupMember.ROLE_ADMIN);
        groupMemberMapper.updateById(target);
        groupMemberMapper.updateById(operator);
        group.setOwnerId(targetUserId);
        group.setUpdatedAt(LocalDateTime.now());
        groupMapper.updateById(group);
        conversationService.setMemberRole(group.getConversationId(), targetUserId, GroupMember.ROLE_OWNER);
        conversationService.setMemberRole(group.getConversationId(), operatorId, GroupMember.ROLE_ADMIN);
        conversationService.updateOwner(group.getConversationId(), targetUserId);
        notifyMembers(group, NotificationEvent.GROUP_OWNER_TRANSFERRED, "群主变更",
                actorName(operatorId) + " 将群主转让给了 " + displayName(targetUserId));
        return detail(group, operatorId);
    }

    /**
     * 解散群：只允许群主；移除全部会话成员并删除群资料，消息记录保留用于审计。
     */
    @Transactional
    public void dissolve(Long groupId, Long operatorId) {
        Group group = requireGroup(groupId);
        GroupMember operator = requireMember(groupId, operatorId);
        if (!GroupMember.ROLE_OWNER.equals(operator.getRole())) {
            throw new BizException(ErrorCode.FORBIDDEN, "只有群主可以解散群聊");
        }
        List<Long> members = memberIds(groupId);
        conversationService.removeAllMembers(group.getConversationId());
        groupMemberMapper.delete(new LambdaQueryWrapper<GroupMember>()
                .eq(GroupMember::getGroupId, groupId));
        groupMapper.deleteById(groupId);
        for (Long memberId : members) {
            publish(new NotificationEvent(memberId, NotificationEvent.GROUP_DISSOLVED,
                    "群聊已解散", "群聊「" + group.getName() + "」已被群主解散",
                    String.valueOf(groupId)));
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
        conversationService.setMemberRole(group.getConversationId(), targetUserId, normalized);
        return detail(group, operatorId);
    }

    /**
     * 生成邀请链接和二维码；邀请码只保存哈希无关的高熵随机串。
     */
    @Transactional
    public GroupInviteResponse createInvite(Long groupId, Long operatorId,
                                            CreateGroupInviteRequest request) {
        Group group = requireGroup(groupId);
        requireManage(requireMember(groupId, operatorId));
        int hours = request.expireHours() == null ? 168 : request.expireHours();
        int maxUses = request.maxUses() == null ? 100 : request.maxUses();
        LocalDateTime expireAt = LocalDateTime.now().plusHours(hours);

        GroupInvite invite = new GroupInvite();
        invite.setGroupId(groupId);
        invite.setCode(nextInviteCode());
        invite.setCreatedBy(operatorId);
        invite.setExpireAt(expireAt);
        invite.setMaxUses(maxUses);
        invite.setUsedCount(0);
        invite.setStatus(GroupInvite.STATUS_ACTIVE);
        invite.setCreatedAt(LocalDateTime.now());
        inviteMapper.insert(invite);

        String url = inviteUrl(invite.getCode());
        return new GroupInviteResponse(
                invite.getCode(),
                url,
                qrDataUrl(url),
                expireAt.format(DateTimeFormatter.ISO_LOCAL_DATE_TIME),
                maxUses,
                0);
    }

    /**
     * 非成员也可以查看群名称、头像、人数和加入方式，但不暴露群成员列表。
     */
    public GroupInvitePreviewResponse previewInvite(String code, Long userId) {
        GroupInvite invite = requireActiveInvite(code);
        Group group = requireGroup(invite.getGroupId());
        Long count = groupMemberMapper.selectCount(new LambdaQueryWrapper<GroupMember>()
                .eq(GroupMember::getGroupId, group.getId()));
        return new GroupInvitePreviewResponse(
                group.getId(),
                group.getConversationId(),
                group.getName(),
                group.getAvatarUrl(),
                displayName(group.getOwnerId()),
                count == null ? 0 : count,
                normalizeJoinMode(group.getJoinMode()),
                isMember(group.getId(), userId));
    }

    @Transactional
    public GroupJoinResult joinByInvite(String code, Long userId, JoinGroupRequest request) {
        GroupInvite invite = requireActiveInvite(code);
        Group group = requireGroup(invite.getGroupId());
        if (isMember(group.getId(), userId)) {
            return new GroupJoinResult("JOINED", group.getId(), group.getConversationId(), null,
                    "你已经在群里了");
        }
        ensureCapacity(group.getId(), 1);
        if (GroupService.JOIN_APPROVAL.equals(normalizeJoinMode(group.getJoinMode()))) {
            GroupJoinRequest joinRequest = createJoinRequestInternal(
                    group, userId, null, "LINK", request == null ? null : request.message());
            if (inviteMapper.consume(invite.getId()) == 0) {
                throw new BizException(ErrorCode.CONFLICT, "邀请链接已失效或达到使用上限");
            }
            return new GroupJoinResult("PENDING", group.getId(), null, joinRequest.getId(),
                    "入群申请已提交，等待管理员审批");
        }
        if (inviteMapper.consume(invite.getId()) == 0) {
            throw new BizException(ErrorCode.CONFLICT, "邀请链接已失效或达到使用上限");
        }
        addMemberInternal(group, userId);
        return new GroupJoinResult("JOINED", group.getId(), group.getConversationId(), null,
                "已加入群聊");
    }

    /**
     * 通过群号/搜索等入口申请加入；FREE 模式直接加入。
     */
    @Transactional
    public GroupJoinResult requestJoin(Long groupId, Long userId, JoinGroupRequest request) {
        Group group = requireGroup(groupId);
        if (isMember(groupId, userId)) {
            return new GroupJoinResult("JOINED", groupId, group.getConversationId(), null,
                    "你已经在群里了");
        }
        ensureCapacity(groupId, 1);
        if (GroupService.JOIN_APPROVAL.equals(normalizeJoinMode(group.getJoinMode()))) {
            GroupJoinRequest joinRequest = createJoinRequestInternal(
                    group, userId, null, "SEARCH", request == null ? null : request.message());
            return new GroupJoinResult("PENDING", groupId, null, joinRequest.getId(),
                    "入群申请已提交，等待管理员审批");
        }
        addMemberInternal(group, userId);
        return new GroupJoinResult("JOINED", groupId, group.getConversationId(), null,
                "已加入群聊");
    }

    public List<GroupJoinRequestResponse> listJoinRequests(Long groupId, Long operatorId) {
        requireManage(requireMember(groupId, operatorId));
        return joinRequestMapper.selectList(new LambdaQueryWrapper<GroupJoinRequest>()
                        .eq(GroupJoinRequest::getGroupId, groupId)
                        .eq(GroupJoinRequest::getStatus, GroupJoinRequest.STATUS_PENDING)
                        .orderByAsc(GroupJoinRequest::getCreatedAt))
                .stream()
                .map(this::toJoinRequestResponse)
                .toList();
    }

    @Transactional
    public GroupJoinResult approveJoin(Long groupId, Long requestId, Long operatorId) {
        Group group = requireGroup(groupId);
        requireManage(requireMember(groupId, operatorId));
        GroupJoinRequest request = requireJoinRequest(groupId, requestId);
        if (request.getStatus() != GroupJoinRequest.STATUS_PENDING) {
            throw new BizException(ErrorCode.CONFLICT, "该申请已处理");
        }
        request.setStatus(GroupJoinRequest.STATUS_APPROVED);
        request.setReviewedBy(operatorId);
        request.setReviewedAt(LocalDateTime.now());
        request.setUpdatedAt(LocalDateTime.now());
        joinRequestMapper.updateById(request);

        if (!isMember(groupId, request.getUserId())) {
            ensureCapacity(groupId, 1);
            addMemberInternal(group, request.getUserId());
        }
        publish(new NotificationEvent(request.getUserId(), NotificationEvent.GROUP_JOIN_APPROVED,
                "入群申请通过", "你已加入群聊「" + group.getName() + "」", String.valueOf(groupId)));
        return new GroupJoinResult("APPROVED", groupId, group.getConversationId(), requestId,
                "已通过申请");
    }

    @Transactional
    public GroupJoinResult rejectJoin(Long groupId, Long requestId, Long operatorId) {
        Group group = requireGroup(groupId);
        requireManage(requireMember(groupId, operatorId));
        GroupJoinRequest request = requireJoinRequest(groupId, requestId);
        if (request.getStatus() != GroupJoinRequest.STATUS_PENDING) {
            throw new BizException(ErrorCode.CONFLICT, "该申请已处理");
        }
        request.setStatus(GroupJoinRequest.STATUS_REJECTED);
        request.setReviewedBy(operatorId);
        request.setReviewedAt(LocalDateTime.now());
        request.setUpdatedAt(LocalDateTime.now());
        joinRequestMapper.updateById(request);
        publish(new NotificationEvent(request.getUserId(), NotificationEvent.GROUP_JOIN_REJECTED,
                "入群申请未通过", "你申请加入群聊「" + group.getName() + "」未通过", String.valueOf(groupId)));
        return new GroupJoinResult("REJECTED", groupId, null, requestId, "已拒绝申请");
    }

    @Transactional
    public GroupDetailResponse muteMember(Long groupId, Long operatorId, Long targetUserId,
                                          int durationSeconds) {
        Group group = requireGroup(groupId);
        GroupMember operator = requireMember(groupId, operatorId);
        requireManage(operator);
        GroupMember target = requireMember(groupId, targetUserId);
        if (!GroupMember.ROLE_MEMBER.equals(target.getRole())) {
            throw new BizException(ErrorCode.FORBIDDEN, "不能禁言群主或管理员");
        }
        LocalDateTime until = LocalDateTime.now().plusSeconds(durationSeconds);
        target.setMuteUntil(until);
        groupMemberMapper.updateById(target);
        conversationService.setMemberMute(group.getConversationId(), targetUserId, until);
        publish(new NotificationEvent(targetUserId, NotificationEvent.GROUP_MEMBER_MUTED,
                "群禁言", "你已被禁言至 " + until.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")),
                String.valueOf(groupId)));
        return detail(group, operatorId);
    }

    @Transactional
    public GroupDetailResponse unmuteMember(Long groupId, Long operatorId, Long targetUserId) {
        Group group = requireGroup(groupId);
        requireManage(requireMember(groupId, operatorId));
        requireMember(groupId, targetUserId);
        // MyBatis-Plus updateById 默认忽略 null 字段，解除禁言必须显式 set null
        groupMemberMapper.update(null, new LambdaUpdateWrapper<GroupMember>()
                .eq(GroupMember::getGroupId, groupId)
                .eq(GroupMember::getUserId, targetUserId)
                .set(GroupMember::getMuteUntil, null));
        conversationService.setMemberMute(group.getConversationId(), targetUserId, null);
        publish(new NotificationEvent(targetUserId, NotificationEvent.GROUP_MEMBER_UNMUTED,
                "群禁言解除", "你已被解除禁言", String.valueOf(groupId)));
        return detail(group, operatorId);
    }

    private GroupJoinRequest createJoinRequestInternal(Group group, Long userId, Long inviterId,
                                                       String source, String message) {
        rateLimitService.check("rl:group_join:" + userId, 10, Duration.ofHours(1));
        if (message != null && !message.isBlank()) {
            moderationService.check(message);
            message = message.trim();
        }
        GroupJoinRequest existing = joinRequestMapper.selectOne(new LambdaQueryWrapper<GroupJoinRequest>()
                .eq(GroupJoinRequest::getGroupId, group.getId())
                .eq(GroupJoinRequest::getUserId, userId));
        if (existing != null && existing.getStatus() == GroupJoinRequest.STATUS_PENDING) {
            return existing;
        }
        GroupJoinRequest request = existing == null ? new GroupJoinRequest() : existing;
        if (existing == null) {
            request.setGroupId(group.getId());
            request.setUserId(userId);
            request.setCreatedAt(LocalDateTime.now());
        }
        request.setInviterId(inviterId);
        request.setSource(source);
        request.setMessage(message);
        request.setStatus(GroupJoinRequest.STATUS_PENDING);
        request.setReviewedBy(null);
        request.setReviewedAt(null);
        request.setUpdatedAt(LocalDateTime.now());
        try {
            if (existing == null) {
                joinRequestMapper.insert(request);
            } else {
                joinRequestMapper.updateById(request);
            }
        } catch (DuplicateKeyException ex) {
            return joinRequestMapper.selectOne(new LambdaQueryWrapper<GroupJoinRequest>()
                    .eq(GroupJoinRequest::getGroupId, group.getId())
                    .eq(GroupJoinRequest::getUserId, userId));
        }

        String actor = displayName(userId);
        for (Long managerId : managerIds(group.getId())) {
            publish(new NotificationEvent(managerId, NotificationEvent.GROUP_JOIN_REQUEST,
                    "入群申请", actor + " 申请加入群聊「" + group.getName() + "」",
                    String.valueOf(group.getId())));
        }
        return request;
    }

    private void addMemberInternal(Group group, Long userId) {
        if (isMember(group.getId(), userId)) {
            return;
        }
        userService.findById(userId);
        ensureCapacity(group.getId(), 1);
        conversationService.addMembers(group.getConversationId(), List.of(userId));
        addMemberRow(group.getId(), userId, GroupMember.ROLE_MEMBER);
        conversationService.setMemberRole(group.getConversationId(), userId, GroupMember.ROLE_MEMBER);
        publish(new NotificationEvent(userId, NotificationEvent.GROUP_JOINED,
                "已加入群聊", "你已加入群聊「" + group.getName() + "」", String.valueOf(group.getId())));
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
                normalizeJoinMode(group.getJoinMode()),
                group.getMuteAll() != null && group.getMuteAll() == 1,
                group.getMaxMembers() == null ? defaultMaxMembers : group.getMaxMembers(),
                me.getMuteUntil() == null ? null : me.getMuteUntil().toString(),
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
                normalizeJoinMode(group.getJoinMode()),
                group.getMuteAll() != null && group.getMuteAll() == 1,
                group.getMaxMembers() == null ? defaultMaxMembers : group.getMaxMembers(),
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
                member.getMuteUntil() == null ? null : member.getMuteUntil().toString(),
                member.getCreatedAt() == null ? null : member.getCreatedAt().toString()
        );
    }

    private GroupJoinRequestResponse toJoinRequestResponse(GroupJoinRequest request) {
        User user = userService.findById(request.getUserId());
        return new GroupJoinRequestResponse(
                request.getId(),
                user.getId(),
                user.getUsername(),
                user.getNickname(),
                user.getAvatarUrl(),
                request.getMessage(),
                request.getStatus(),
                request.getCreatedAt() == null ? null : request.getCreatedAt().toString());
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

    private GroupJoinRequest requireJoinRequest(Long groupId, Long requestId) {
        GroupJoinRequest request = joinRequestMapper.selectById(requestId);
        if (request == null || !request.getGroupId().equals(groupId)) {
            throw new BizException(ErrorCode.NOT_FOUND, "入群申请不存在");
        }
        return request;
    }

    private GroupInvite requireActiveInvite(String code) {
        GroupInvite invite = inviteMapper.selectOne(new LambdaQueryWrapper<GroupInvite>()
                .eq(GroupInvite::getCode, code));
        if (invite == null
                || !GroupInvite.STATUS_ACTIVE.equals(invite.getStatus())
                || (invite.getExpireAt() != null && invite.getExpireAt().isBefore(LocalDateTime.now()))
                || (invite.getMaxUses() != null && invite.getUsedCount() != null
                && invite.getUsedCount() >= invite.getMaxUses())) {
            throw new BizException(ErrorCode.NOT_FOUND, "邀请链接不存在或已失效");
        }
        return invite;
    }

    private void ensureCapacity(Long groupId, int adding) {
        Group group = requireGroup(groupId);
        int limit = group.getMaxMembers() == null
                ? defaultMaxMembers : Math.min(MAX_MEMBERS_LIMIT, group.getMaxMembers());
        Long count = groupMemberMapper.selectCount(new LambdaQueryWrapper<GroupMember>()
                .eq(GroupMember::getGroupId, groupId));
        if ((count == null ? 0 : count) + adding > limit) {
            throw new BizException(ErrorCode.BAD_REQUEST, "群成员不能超过 " + limit + " 人");
        }
    }

    private boolean isMember(Long groupId, Long userId) {
        return groupMemberMapper.selectCount(new LambdaQueryWrapper<GroupMember>()
                .eq(GroupMember::getGroupId, groupId)
                .eq(GroupMember::getUserId, userId)) > 0;
    }

    private List<Long> managerIds(Long groupId) {
        return groupMemberMapper.selectList(new LambdaQueryWrapper<GroupMember>()
                        .eq(GroupMember::getGroupId, groupId)
                        .in(GroupMember::getRole, GroupMember.ROLE_OWNER, GroupMember.ROLE_ADMIN))
                .stream()
                .map(GroupMember::getUserId)
                .toList();
    }

    private void notifyMembers(Group group, String type, String title, String content) {
        for (Long memberId : memberIds(group.getId())) {
            publish(new NotificationEvent(memberId, type, title, content, String.valueOf(group.getId())));
        }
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

    private String displayName(Long userId) {
        User user = userService.findByIdOrNull(userId);
        if (user == null) {
            return "用户";
        }
        return user.getNickname() == null || user.getNickname().isBlank()
                ? user.getUsername() : user.getNickname();
    }

    private String actorName(Long userId) {
        return displayName(userId);
    }

    private String normalizeJoinMode(String value) {
        String normalized = value == null ? "" : value.trim().toUpperCase();
        if (normalized.isEmpty()) {
            return JOIN_FREE;
        }
        if (!JOIN_FREE.equals(normalized) && !JOIN_APPROVAL.equals(normalized)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "joinMode 只能是 FREE 或 APPROVAL");
        }
        return normalized;
    }

    private String nextInviteCode() {
        for (int attempt = 0; attempt < 5; attempt++) {
            StringBuilder builder = new StringBuilder(16);
            for (int i = 0; i < 16; i++) {
                builder.append(CODE_CHARS.charAt(RANDOM.nextInt(CODE_CHARS.length())));
            }
            String code = builder.toString();
            if (inviteMapper.selectCount(new LambdaQueryWrapper<GroupInvite>()
                    .eq(GroupInvite::getCode, code)) == 0) {
                return code;
            }
        }
        throw new BizException(ErrorCode.INTERNAL_ERROR, "生成邀请码失败");
    }

    private String inviteUrl(String code) {
        String base = inviteBaseUrl == null ? "" : inviteBaseUrl.trim();
        if (!base.endsWith("/")) {
            base = base + "/";
        }
        return base + "?join=" + code;
    }

    private String qrDataUrl(String url) {
        try {
            BitMatrix matrix = new MultiFormatWriter().encode(url, BarcodeFormat.QR_CODE, 280, 280);
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            ImageIO.write(MatrixToImageWriter.toBufferedImage(matrix), "PNG", output);
            return "data:image/png;base64," + Base64.getEncoder().encodeToString(output.toByteArray());
        } catch (Exception ex) {
            return null;
        }
    }

    private void publish(NotificationEvent event) {
        eventPublisher.publishEvent(event);
    }
}
