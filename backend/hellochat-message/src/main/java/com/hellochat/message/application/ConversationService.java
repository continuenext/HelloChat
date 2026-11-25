package com.hellochat.message.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.event.ConversationHiddenEvent;
import com.hellochat.common.exception.BizException;
import com.hellochat.contact.api.dto.UserSummary;
import com.hellochat.contact.application.ContactService;
import com.hellochat.message.api.dto.ConversationResponse;
import com.hellochat.message.api.dto.MessageResponse;
import com.hellochat.message.domain.Conversation;
import com.hellochat.message.domain.ConversationMember;
import com.hellochat.message.domain.Message;
import com.hellochat.message.infrastructure.mapper.ConversationMapper;
import com.hellochat.message.infrastructure.mapper.ConversationMemberMapper;
import com.hellochat.message.infrastructure.mapper.MessageMapper;
import com.hellochat.user.application.UserService;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class ConversationService {

    private final ConversationMapper conversationMapper;
    private final ConversationMemberMapper memberMapper;
    private final MessageMapper messageMapper;
    private final ContactService contactService;
    private final UserService userService;
    private final ApplicationEventPublisher eventPublisher;

    public ConversationService(ConversationMapper conversationMapper,
                               ConversationMemberMapper memberMapper,
                               MessageMapper messageMapper,
                               ContactService contactService,
                               UserService userService,
                               ApplicationEventPublisher eventPublisher) {
        this.conversationMapper = conversationMapper;
        this.memberMapper = memberMapper;
        this.messageMapper = messageMapper;
        this.contactService = contactService;
        this.userService = userService;
        this.eventPublisher = eventPublisher;
    }

    @Transactional
    public ConversationResponse createSingle(Long userId, Long peerUserId) {
        if (userId.equals(peerUserId)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "不能和自己创建会话");
        }
        userService.findById(peerUserId);
        if (!contactService.isFriend(userId, peerUserId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "只能与好友发起会话");
        }

        long first = Math.min(userId, peerUserId);
        long second = Math.max(userId, peerUserId);
        String bizKey = "S:" + first + ":" + second;

        Conversation existing = conversationMapper.selectOne(
                new LambdaQueryWrapper<Conversation>().eq(Conversation::getBizKey, bizKey));
        if (existing != null) {
            ConversationMember mine = memberOf(existing.getId(), userId);
            if (mine.getDeletedAt() != null) {
                mine.setDeletedAt(null);
                mine.setUpdatedAt(LocalDateTime.now());
                memberMapper.updateById(mine);
            }
            return toResponse(existing, mine);
        }

        Conversation conversation = new Conversation();
        conversation.setType(Conversation.TYPE_SINGLE);
        conversation.setBizKey(bizKey);
        conversation.setLastSeq(0L);
        conversation.setCreatedAt(LocalDateTime.now());
        conversation.setUpdatedAt(LocalDateTime.now());
        try {
            conversationMapper.insert(conversation);
        } catch (DuplicateKeyException ex) {
            Conversation raced = conversationMapper.selectOne(
                    new LambdaQueryWrapper<Conversation>().eq(Conversation::getBizKey, bizKey));
            return toResponse(raced, memberOf(raced.getId(), userId));
        }

        ConversationMember mine = addMember(conversation.getId(), userId);
        addMember(conversation.getId(), peerUserId);
        return toResponse(conversation, mine);
    }

    @Transactional
    public Conversation createGroupConversation(Long ownerId, String name, Collection<Long> memberIds) {
        Conversation conversation = new Conversation();
        conversation.setType(Conversation.TYPE_GROUP);
        conversation.setName(name);
        conversation.setOwnerId(ownerId);
        conversation.setLastSeq(0L);
        conversation.setCreatedAt(LocalDateTime.now());
        conversation.setUpdatedAt(LocalDateTime.now());
        conversationMapper.insert(conversation);

        addMember(conversation.getId(), ownerId);
        Set<Long> unique = new HashSet<>(memberIds);
        for (Long memberId : unique) {
            if (!ownerId.equals(memberId)) {
                addMember(conversation.getId(), memberId);
            }
        }
        return conversation;
    }

    @Transactional
    public void addMembers(Long conversationId, Collection<Long> userIds) {
        for (Long userId : new HashSet<>(userIds)) {
            Long count = memberMapper.selectCount(new LambdaQueryWrapper<ConversationMember>()
                    .eq(ConversationMember::getConversationId, conversationId)
                    .eq(ConversationMember::getUserId, userId));
            if (count == 0) {
                addMember(conversationId, userId);
            }
        }
    }

    @Transactional
    public void removeMember(Long conversationId, Long userId) {
        memberMapper.delete(new LambdaQueryWrapper<ConversationMember>()
                .eq(ConversationMember::getConversationId, conversationId)
                .eq(ConversationMember::getUserId, userId));
    }

    /**
     * 群解散：移除会话的全部成员，保留消息记录用于审计。
     */
    @Transactional
    public void removeAllMembers(Long conversationId) {
        memberMapper.delete(new LambdaQueryWrapper<ConversationMember>()
                .eq(ConversationMember::getConversationId, conversationId));
    }

    /**
     * 删除会话是当前用户维度的隐藏，不影响对方；新消息会重新显示。
     */
    @Transactional
    public void hideConversation(Long userId, Long conversationId) {
        Conversation conversation = conversationMapper.selectById(conversationId);
        if (conversation == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "会话不存在");
        }
        ConversationMember member = memberOf(conversationId, userId);
        member.setDeletedAt(LocalDateTime.now());
        member.setLastReadSeq(conversation.getLastSeq() == null ? 0L : conversation.getLastSeq());
        member.setUpdatedAt(LocalDateTime.now());
        memberMapper.updateById(member);
        eventPublisher.publishEvent(new ConversationHiddenEvent(userId, conversationId));
    }

    @Transactional
    public void unhideMembers(Long conversationId) {
        memberMapper.update(null, new LambdaUpdateWrapper<ConversationMember>()
                .eq(ConversationMember::getConversationId, conversationId)
                .isNotNull(ConversationMember::getDeletedAt)
                .set(ConversationMember::getDeletedAt, null)
                .set(ConversationMember::getUpdatedAt, LocalDateTime.now()));
    }

    @Transactional
    public void setMemberRole(Long conversationId, Long userId, String role) {
        ConversationMember member = memberOf(conversationId, userId);
        member.setRole(role);
        member.setUpdatedAt(LocalDateTime.now());
        memberMapper.updateById(member);
    }

    @Transactional
    public void setMemberMute(Long conversationId, Long userId, LocalDateTime muteUntil) {
        memberOf(conversationId, userId);
        memberMapper.update(null, new LambdaUpdateWrapper<ConversationMember>()
                .eq(ConversationMember::getConversationId, conversationId)
                .eq(ConversationMember::getUserId, userId)
                .set(ConversationMember::getMuteUntil, muteUntil)
                .set(ConversationMember::getUpdatedAt, LocalDateTime.now()));
    }

    @Transactional
    public void setMuteAll(Long conversationId, boolean muteAll) {
        Conversation conversation = conversationMapper.selectById(conversationId);
        if (conversation == null) {
            return;
        }
        conversation.setMuteAll(muteAll ? 1 : 0);
        conversation.setUpdatedAt(LocalDateTime.now());
        conversationMapper.updateById(conversation);
    }

    @Transactional
    public void updateOwner(Long conversationId, Long ownerId) {
        Conversation conversation = conversationMapper.selectById(conversationId);
        if (conversation == null) {
            return;
        }
        conversation.setOwnerId(ownerId);
        conversation.setUpdatedAt(LocalDateTime.now());
        conversationMapper.updateById(conversation);
    }

    @Transactional
    public void updateName(Long conversationId, String name) {
        Conversation conversation = conversationMapper.selectById(conversationId);
        if (conversation == null) {
            return;
        }
        conversation.setName(name);
        conversation.setUpdatedAt(LocalDateTime.now());
        conversationMapper.updateById(conversation);
    }

    public long countMembers(Long conversationId) {
        Long count = memberMapper.selectCount(new LambdaQueryWrapper<ConversationMember>()
                .eq(ConversationMember::getConversationId, conversationId));
        return count == null ? 0 : count;
    }

    public List<Long> memberIds(Long conversationId) {
        return memberMapper.selectList(new LambdaQueryWrapper<ConversationMember>()
                        .eq(ConversationMember::getConversationId, conversationId))
                .stream()
                .map(ConversationMember::getUserId)
                .toList();
    }

    public List<ConversationResponse> listConversations(Long userId) {
        List<ConversationMember> members = memberMapper.selectList(
                new LambdaQueryWrapper<ConversationMember>()
                        .eq(ConversationMember::getUserId, userId)
                        .isNull(ConversationMember::getDeletedAt));
        Map<Long, ConversationMember> memberByConversation = members.stream()
                .collect(Collectors.toMap(ConversationMember::getConversationId, m -> m, (a, b) -> a));

        return members.stream()
                .map(member -> conversationMapper.selectById(member.getConversationId()))
                .filter(Objects::nonNull)
                .sorted(Comparator.comparing(Conversation::getUpdatedAt,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .map(conversation -> toResponse(conversation,
                        memberByConversation.get(conversation.getId())))
                .toList();
    }

    private ConversationMember addMember(Long conversationId, Long userId) {
        ConversationMember member = new ConversationMember();
        member.setConversationId(conversationId);
        member.setUserId(userId);
        member.setLastReadSeq(0L);
        member.setRole("MEMBER");
        member.setCreatedAt(LocalDateTime.now());
        member.setUpdatedAt(LocalDateTime.now());
        memberMapper.insert(member);
        return member;
    }

    private ConversationMember memberOf(Long conversationId, Long userId) {
        ConversationMember member = memberMapper.selectOne(
                new LambdaQueryWrapper<ConversationMember>()
                        .eq(ConversationMember::getConversationId, conversationId)
                        .eq(ConversationMember::getUserId, userId));
        if (member == null) {
            throw new BizException(ErrorCode.FORBIDDEN, "你不在该会话中");
        }
        return member;
    }

    private ConversationResponse toResponse(Conversation conversation, ConversationMember member) {
        // 当前账号删除过的消息不能再次出现在会话预览和未读数里
        String visibleToUser = "NOT EXISTS (SELECT 1 FROM hc_message_user_delete d "
                + "WHERE d.message_id = hc_message.id AND d.user_id = {0})";
        Message lastMessage = messageMapper.selectOne(
                new LambdaQueryWrapper<Message>()
                        .eq(Message::getConversationId, conversation.getId())
                        .apply(visibleToUser, member.getUserId())
                        .orderByDesc(Message::getSeq)
                        .last("LIMIT 1"));

        long lastReadSeq = member.getLastReadSeq() == null ? 0L : member.getLastReadSeq();
        Long unread = messageMapper.selectCount(
                new LambdaQueryWrapper<Message>()
                        .eq(Message::getConversationId, conversation.getId())
                        .gt(Message::getSeq, lastReadSeq)
                        .ne(Message::getSenderId, member.getUserId())
                        .apply(visibleToUser, member.getUserId()));

        UserSummary peer = null;
        String name = conversation.getName();
        long memberCount = 2L;
        if (Conversation.TYPE_SINGLE.equals(conversation.getType())) {
            ConversationMember other = memberMapper.selectOne(
                    new LambdaQueryWrapper<ConversationMember>()
                            .eq(ConversationMember::getConversationId, conversation.getId())
                            .ne(ConversationMember::getUserId, member.getUserId())
                            .last("LIMIT 1"));
            if (other != null) {
                UserSummary summary = UserSummary.from(userService.findById(other.getUserId()));
                peer = summary;
                name = summary.nickname();
            }
        } else {
            memberCount = countMembers(conversation.getId());
        }

        return new ConversationResponse(
                conversation.getId(),
                conversation.getType(),
                peer,
                name,
                memberCount,
                conversation.getLastSeq() == null ? 0L : conversation.getLastSeq(),
                unread == null ? 0L : unread,
                lastMessage == null ? null : MessageResponse.from(lastMessage),
                // 会话 updated_at 由 MySQL CURRENT_TIMESTAMP 写入（UTC），消息时间是 JVM 本地时间；
                // 列表展示统一使用最后一条消息的本地时间，避免相差 8 小时。
                lastMessage != null && lastMessage.getCreatedAt() != null
                        ? lastMessage.getCreatedAt().toString()
                        : (conversation.getUpdatedAt() == null
                                ? null : conversation.getUpdatedAt().toString())
        );
    }
}
