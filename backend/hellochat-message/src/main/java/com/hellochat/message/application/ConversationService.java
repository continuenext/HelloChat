package com.hellochat.message.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.hellochat.common.api.ErrorCode;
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
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

@Service
public class ConversationService {

    private final ConversationMapper conversationMapper;
    private final ConversationMemberMapper memberMapper;
    private final MessageMapper messageMapper;
    private final ContactService contactService;
    private final UserService userService;

    public ConversationService(ConversationMapper conversationMapper,
                               ConversationMemberMapper memberMapper,
                               MessageMapper messageMapper,
                               ContactService contactService,
                               UserService userService) {
        this.conversationMapper = conversationMapper;
        this.memberMapper = memberMapper;
        this.messageMapper = messageMapper;
        this.contactService = contactService;
        this.userService = userService;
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
            return toResponse(existing, memberOf(existing.getId(), userId));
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

    public List<ConversationResponse> listConversations(Long userId) {
        List<ConversationMember> members = memberMapper.selectList(
                new LambdaQueryWrapper<ConversationMember>()
                        .eq(ConversationMember::getUserId, userId));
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
        Message lastMessage = messageMapper.selectOne(
                new LambdaQueryWrapper<Message>()
                        .eq(Message::getConversationId, conversation.getId())
                        .orderByDesc(Message::getSeq)
                        .last("LIMIT 1"));

        long lastReadSeq = member.getLastReadSeq() == null ? 0L : member.getLastReadSeq();
        Long unread = messageMapper.selectCount(
                new LambdaQueryWrapper<Message>()
                        .eq(Message::getConversationId, conversation.getId())
                        .gt(Message::getSeq, lastReadSeq)
                        .ne(Message::getSenderId, member.getUserId()));

        UserSummary peer = null;
        if (Conversation.TYPE_SINGLE.equals(conversation.getType())) {
            ConversationMember other = memberMapper.selectOne(
                    new LambdaQueryWrapper<ConversationMember>()
                            .eq(ConversationMember::getConversationId, conversation.getId())
                            .ne(ConversationMember::getUserId, member.getUserId())
                            .last("LIMIT 1"));
            if (other != null) {
                peer = UserSummary.from(userService.findById(other.getUserId()));
            }
        }

        return new ConversationResponse(
                conversation.getId(),
                conversation.getType(),
                peer,
                conversation.getLastSeq() == null ? 0L : conversation.getLastSeq(),
                unread == null ? 0L : unread,
                lastMessage == null ? null : MessageResponse.from(lastMessage),
                conversation.getUpdatedAt() == null ? null : conversation.getUpdatedAt().toString()
        );
    }
}
