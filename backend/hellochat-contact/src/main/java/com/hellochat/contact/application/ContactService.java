package com.hellochat.contact.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.event.NotificationEvent;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.moderation.ContentModerationService;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.contact.api.dto.BlacklistResponse;
import com.hellochat.contact.api.dto.CreateFriendTagRequest;
import com.hellochat.contact.api.dto.FriendRequestResponse;
import com.hellochat.contact.api.dto.FriendResponse;
import com.hellochat.contact.api.dto.FriendTagResponse;
import com.hellochat.contact.api.dto.UpdateFriendRequest;
import com.hellochat.contact.api.dto.UserSummary;
import com.hellochat.contact.domain.BlacklistEntry;
import com.hellochat.contact.domain.Friend;
import com.hellochat.contact.domain.FriendRequest;
import com.hellochat.contact.domain.FriendTag;
import com.hellochat.contact.domain.FriendTagLink;
import com.hellochat.contact.infrastructure.mapper.BlacklistMapper;
import com.hellochat.contact.infrastructure.mapper.FriendMapper;
import com.hellochat.contact.infrastructure.mapper.FriendRequestMapper;
import com.hellochat.contact.infrastructure.mapper.FriendTagLinkMapper;
import com.hellochat.contact.infrastructure.mapper.FriendTagMapper;
import com.hellochat.user.application.UserService;
import com.hellochat.user.domain.User;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.List;

@Service
public class ContactService {

    private final FriendRequestMapper friendRequestMapper;
    private final FriendMapper friendMapper;
    private final BlacklistMapper blacklistMapper;
    private final FriendTagMapper friendTagMapper;
    private final FriendTagLinkMapper friendTagLinkMapper;
    private final UserService userService;
    private final ApplicationEventPublisher eventPublisher;
    private final RateLimitService rateLimitService;
    private final ContentModerationService moderationService;
    private final PresenceService presenceService;

    public ContactService(FriendRequestMapper friendRequestMapper,
                          FriendMapper friendMapper,
                          BlacklistMapper blacklistMapper,
                          FriendTagMapper friendTagMapper,
                          FriendTagLinkMapper friendTagLinkMapper,
                          UserService userService,
                          ApplicationEventPublisher eventPublisher,
                          RateLimitService rateLimitService,
                          ContentModerationService moderationService,
                          PresenceService presenceService) {
        this.friendRequestMapper = friendRequestMapper;
        this.friendMapper = friendMapper;
        this.blacklistMapper = blacklistMapper;
        this.friendTagMapper = friendTagMapper;
        this.friendTagLinkMapper = friendTagLinkMapper;
        this.userService = userService;
        this.eventPublisher = eventPublisher;
        this.rateLimitService = rateLimitService;
        this.moderationService = moderationService;
        this.presenceService = presenceService;
    }

    @Transactional
    public void sendRequest(Long fromUserId, Long toUserId, String message) {
        if (fromUserId.equals(toUserId)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "不能添加自己为好友");
        }
        userService.findById(toUserId);
        if (isFriend(fromUserId, toUserId)) {
            throw new BizException(ErrorCode.CONFLICT, "你们已经是好友了");
        }
        Long pending = friendRequestMapper.selectCount(
                new LambdaQueryWrapper<FriendRequest>()
                        .eq(FriendRequest::getStatus, FriendRequest.STATUS_PENDING)
                        .and(wrapper -> wrapper
                                .eq(FriendRequest::getFromUserId, fromUserId)
                                .eq(FriendRequest::getToUserId, toUserId)
                                .or()
                                .eq(FriendRequest::getFromUserId, toUserId)
                                .eq(FriendRequest::getToUserId, fromUserId)));
        if (pending > 0) {
            throw new BizException(ErrorCode.CONFLICT, "已有待处理的好友申请");
        }
        rateLimitService.check("rl:friend_request:" + fromUserId, 20, Duration.ofHours(1));
        moderationService.check(message);

        FriendRequest request = new FriendRequest();
        request.setFromUserId(fromUserId);
        request.setToUserId(toUserId);
        request.setMessage(message);
        request.setStatus(FriendRequest.STATUS_PENDING);
        request.setCreatedAt(LocalDateTime.now());
        friendRequestMapper.insert(request);

        User fromUser = userService.findById(fromUserId);
        String fromName = fromUser.getNickname() != null ? fromUser.getNickname() : fromUser.getUsername();
        eventPublisher.publishEvent(new NotificationEvent(
                toUserId,
                NotificationEvent.FRIEND_REQUEST,
                "新的好友申请",
                fromName + " 请求添加你为好友",
                String.valueOf(request.getId())
        ));
    }

    public List<FriendRequestResponse> listIncomingRequests(Long userId) {
        return friendRequestMapper.selectList(
                        new LambdaQueryWrapper<FriendRequest>()
                                .eq(FriendRequest::getToUserId, userId)
                                .eq(FriendRequest::getStatus, FriendRequest.STATUS_PENDING)
                                .orderByDesc(FriendRequest::getCreatedAt))
                .stream()
                .map(this::toResponse)
                .toList();
    }

    @Transactional
    public void acceptRequest(Long userId, Long requestId) {
        FriendRequest request = requirePendingRequest(userId, requestId);
        request.setStatus(FriendRequest.STATUS_ACCEPTED);
        friendRequestMapper.updateById(request);
        addFriend(userId, request.getFromUserId());
        addFriend(request.getFromUserId(), userId);

        User accepter = userService.findById(userId);
        String accepterName = accepter.getNickname() != null ? accepter.getNickname() : accepter.getUsername();
        eventPublisher.publishEvent(new NotificationEvent(
                request.getFromUserId(),
                NotificationEvent.FRIEND_ACCEPTED,
                "好友申请已通过",
                accepterName + " 已通过你的好友申请",
                null
        ));
    }

    @Transactional
    public void rejectRequest(Long userId, Long requestId) {
        FriendRequest request = requirePendingRequest(userId, requestId);
        request.setStatus(FriendRequest.STATUS_REJECTED);
        friendRequestMapper.updateById(request);
    }

    public List<FriendResponse> listFriends(Long userId) {
        List<FriendTag> tags = friendTagMapper.selectList(new LambdaQueryWrapper<FriendTag>()
                .eq(FriendTag::getUserId, userId));
        java.util.Map<Long, FriendTagResponse> tagById = tags.stream()
                .collect(java.util.stream.Collectors.toMap(
                        FriendTag::getId,
                        tag -> new FriendTagResponse(tag.getId(), tag.getName())));
        java.util.Map<Long, List<FriendTagResponse>> tagsByFriend = new java.util.HashMap<>();
        for (FriendTagLink link : friendTagLinkMapper.selectList(
                new LambdaQueryWrapper<FriendTagLink>().eq(FriendTagLink::getUserId, userId))) {
            FriendTagResponse tag = tagById.get(link.getTagId());
            if (tag != null) {
                tagsByFriend.computeIfAbsent(link.getFriendId(), ignored -> new java.util.ArrayList<>())
                        .add(tag);
            }
        }
        return friendMapper.selectList(
                        new LambdaQueryWrapper<Friend>()
                                .eq(Friend::getUserId, userId)
                                .orderByDesc(Friend::getStarred)
                                .orderByAsc(Friend::getCreatedAt))
                .stream()
                .map(friend -> {
                    User user = userService.findById(friend.getFriendId());
                    return new FriendResponse(
                            user.getId(),
                            user.getUsername(),
                            user.getNickname(),
                            user.getAvatarUrl(),
                            user.getSignature(),
                            friend.getRemark(),
                            friend.getStarred() != null && friend.getStarred() == 1,
                            presenceService.presenceOf(user.getId()),
                            tagsByFriend.getOrDefault(friend.getFriendId(), List.of())
                    );
                })
                .toList();
    }

    @Transactional
    public void updateFriend(Long userId, Long friendId, UpdateFriendRequest request) {
        Friend friend = friendMapper.selectOne(new LambdaQueryWrapper<Friend>()
                .eq(Friend::getUserId, userId)
                .eq(Friend::getFriendId, friendId));
        if (friend == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "好友不存在");
        }
        if (request.remark() != null) {
            String remark = request.remark().trim();
            if (remark.length() > 32) {
                throw new BizException(ErrorCode.BAD_REQUEST, "备注不能超过 32 字");
            }
            moderationService.check(remark);
            friend.setRemark(remark.isEmpty() ? null : remark);
        }
        if (request.starred() != null) {
            friend.setStarred(request.starred() ? 1 : 0);
        }
        friendMapper.updateById(friend);
    }

    public User updatePresence(Long userId, String mode) {
        return presenceService.updateMode(userId, mode);
    }

    public void markActive(Long userId) {
        presenceService.markActive(userId);
    }

    public List<FriendTagResponse> listTags(Long userId) {
        return friendTagMapper.selectList(new LambdaQueryWrapper<FriendTag>()
                        .eq(FriendTag::getUserId, userId)
                        .orderByAsc(FriendTag::getCreatedAt))
                .stream()
                .map(tag -> new FriendTagResponse(tag.getId(), tag.getName()))
                .toList();
    }

    @Transactional
    public FriendTagResponse createTag(Long userId, CreateFriendTagRequest request) {
        String name = request.name().trim();
        if (name.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "标签名称不能为空");
        }
        moderationService.check(name);
        rateLimitService.check("rl:friend_tag:" + userId, 60, Duration.ofHours(1));
        FriendTag tag = new FriendTag();
        tag.setUserId(userId);
        tag.setName(name);
        tag.setCreatedAt(LocalDateTime.now());
        try {
            friendTagMapper.insert(tag);
        } catch (org.springframework.dao.DuplicateKeyException ex) {
            throw new BizException(ErrorCode.CONFLICT, "标签已存在");
        }
        return new FriendTagResponse(tag.getId(), tag.getName());
    }

    @Transactional
    public void deleteTag(Long userId, Long tagId) {
        FriendTag tag = friendTagMapper.selectById(tagId);
        if (tag == null || !tag.getUserId().equals(userId)) {
            throw new BizException(ErrorCode.NOT_FOUND, "标签不存在");
        }
        friendTagMapper.deleteById(tagId);
        friendTagLinkMapper.delete(new LambdaQueryWrapper<FriendTagLink>()
                .eq(FriendTagLink::getUserId, userId)
                .eq(FriendTagLink::getTagId, tagId));
    }

    @Transactional
    public void setFriendTags(Long userId, Long friendId, List<Long> tagIds) {
        if (!isFriend(userId, friendId)) {
            throw new BizException(ErrorCode.NOT_FOUND, "好友不存在");
        }
        List<Long> ids = tagIds == null ? List.of() : tagIds.stream()
                .filter(java.util.Objects::nonNull)
                .distinct()
                .limit(20)
                .toList();
        if (!ids.isEmpty()) {
            Long count = friendTagMapper.selectCount(new LambdaQueryWrapper<FriendTag>()
                    .eq(FriendTag::getUserId, userId)
                    .in(FriendTag::getId, ids));
            if (count == null || count != ids.size()) {
                throw new BizException(ErrorCode.BAD_REQUEST, "标签不存在");
            }
        }
        friendTagLinkMapper.delete(new LambdaQueryWrapper<FriendTagLink>()
                .eq(FriendTagLink::getUserId, userId)
                .eq(FriendTagLink::getFriendId, friendId));
        for (Long tagId : ids) {
            FriendTagLink link = new FriendTagLink();
            link.setUserId(userId);
            link.setFriendId(friendId);
            link.setTagId(tagId);
            link.setCreatedAt(LocalDateTime.now());
            try {
                friendTagLinkMapper.insert(link);
            } catch (org.springframework.dao.DuplicateKeyException ignored) {
                // 幂等
            }
        }
    }

    @Transactional
    public void deleteFriend(Long userId, Long friendUserId) {
        friendMapper.delete(new LambdaQueryWrapper<Friend>()
                .eq(Friend::getUserId, userId)
                .eq(Friend::getFriendId, friendUserId));
        friendMapper.delete(new LambdaQueryWrapper<Friend>()
                .eq(Friend::getUserId, friendUserId)
                .eq(Friend::getFriendId, userId));
        friendTagLinkMapper.delete(new LambdaQueryWrapper<FriendTagLink>()
                .and(wrapper -> wrapper
                        .eq(FriendTagLink::getUserId, userId)
                        .eq(FriendTagLink::getFriendId, friendUserId)
                        .or()
                        .eq(FriendTagLink::getUserId, friendUserId)
                        .eq(FriendTagLink::getFriendId, userId)));
    }

    public List<BlacklistResponse> listBlacklist(Long userId) {
        return blacklistMapper.selectList(
                        new LambdaQueryWrapper<BlacklistEntry>()
                                .eq(BlacklistEntry::getUserId, userId)
                                .orderByDesc(BlacklistEntry::getCreatedAt))
                .stream()
                .map(entry -> {
                    User user = userService.findById(entry.getBlockedUserId());
                    return new BlacklistResponse(
                            user.getId(),
                            user.getUsername(),
                            user.getNickname(),
                            user.getAvatarUrl(),
                            entry.getCreatedAt() == null ? null : entry.getCreatedAt().toString()
                    );
                })
                .toList();
    }

    @Transactional
    public void block(Long userId, Long targetUserId) {
        if (userId.equals(targetUserId)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "不能拉黑自己");
        }
        userService.findById(targetUserId);
        if (hasBlocked(userId, targetUserId)) {
            return;
        }
        BlacklistEntry entry = new BlacklistEntry();
        entry.setUserId(userId);
        entry.setBlockedUserId(targetUserId);
        entry.setCreatedAt(LocalDateTime.now());
        blacklistMapper.insert(entry);
    }

    @Transactional
    public void unblock(Long userId, Long targetUserId) {
        blacklistMapper.delete(new LambdaQueryWrapper<BlacklistEntry>()
                .eq(BlacklistEntry::getUserId, userId)
                .eq(BlacklistEntry::getBlockedUserId, targetUserId));
    }

    public boolean isFriend(Long userId, Long otherUserId) {
        return friendMapper.selectCount(new LambdaQueryWrapper<Friend>()
                .eq(Friend::getUserId, userId)
                .eq(Friend::getFriendId, otherUserId)) > 0;
    }

    public List<Long> friendIds(Long userId) {
        return friendMapper.selectList(new LambdaQueryWrapper<Friend>()
                        .eq(Friend::getUserId, userId))
                .stream()
                .map(Friend::getFriendId)
                .toList();
    }

    public boolean hasBlocked(Long userId, Long otherUserId) {
        return blacklistMapper.selectCount(new LambdaQueryWrapper<BlacklistEntry>()
                .eq(BlacklistEntry::getUserId, userId)
                .eq(BlacklistEntry::getBlockedUserId, otherUserId)) > 0;
    }

    public boolean hasAnyBlock(Long userA, Long userB) {
        return hasBlocked(userA, userB) || hasBlocked(userB, userA);
    }

    private FriendRequest requirePendingRequest(Long userId, Long requestId) {
        FriendRequest request = friendRequestMapper.selectById(requestId);
        if (request == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "好友申请不存在");
        }
        if (!request.getToUserId().equals(userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "无权处理该申请");
        }
        if (request.getStatus() == null || request.getStatus() != FriendRequest.STATUS_PENDING) {
            throw new BizException(ErrorCode.CONFLICT, "该申请已处理");
        }
        return request;
    }

    private void addFriend(Long userId, Long friendId) {
        Long count = friendMapper.selectCount(new LambdaQueryWrapper<Friend>()
                .eq(Friend::getUserId, userId)
                .eq(Friend::getFriendId, friendId));
        if (count > 0) {
            return;
        }
        Friend friend = new Friend();
        friend.setUserId(userId);
        friend.setFriendId(friendId);
        friend.setStarred(0);
        friend.setCreatedAt(LocalDateTime.now());
        friendMapper.insert(friend);
    }

    private FriendRequestResponse toResponse(FriendRequest request) {
        User fromUser = userService.findById(request.getFromUserId());
        return new FriendRequestResponse(
                request.getId(),
                UserSummary.from(fromUser),
                request.getMessage(),
                request.getStatus(),
                request.getCreatedAt() == null ? null : request.getCreatedAt().toString()
        );
    }
}
