package com.hellochat.message.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.event.MessageSentEvent;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.moderation.ContentModerationService;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.contact.application.ContactService;
import com.hellochat.message.api.dto.HistoryResponse;
import com.hellochat.message.api.dto.MessageResponse;
import com.hellochat.message.api.dto.SendMessageRequest;
import com.hellochat.message.api.dto.SyncResponse;
import com.hellochat.message.domain.Conversation;
import com.hellochat.message.domain.ConversationMember;
import com.hellochat.message.domain.Message;
import com.hellochat.message.infrastructure.cache.HotMessageCache;
import com.hellochat.message.infrastructure.mapper.ConversationMapper;
import com.hellochat.message.infrastructure.mapper.ConversationMemberMapper;
import com.hellochat.message.infrastructure.mapper.MessageMapper;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

@Service
public class MessageService {

    private final MessageMapper messageMapper;
    private final ConversationMapper conversationMapper;
    private final ConversationMemberMapper memberMapper;
    private final ContactService contactService;
    private final HotMessageCache hotMessageCache;
    private final RateLimitService rateLimitService;
    private final ApplicationEventPublisher eventPublisher;
    private final MeterRegistry meterRegistry;
    private final ObjectMapper objectMapper;
    private final ContentModerationService moderationService;
    private final int messageRateLimitPerSecond;

    public MessageService(MessageMapper messageMapper,
                          ConversationMapper conversationMapper,
                          ConversationMemberMapper memberMapper,
                          ContactService contactService,
                          HotMessageCache hotMessageCache,
                          RateLimitService rateLimitService,
                          ApplicationEventPublisher eventPublisher,
                          MeterRegistry meterRegistry,
                          ObjectMapper objectMapper,
                          ContentModerationService moderationService,
                          @Value("${app.rate-limit.message-per-second:20}") int messageRateLimitPerSecond) {
        this.messageMapper = messageMapper;
        this.conversationMapper = conversationMapper;
        this.memberMapper = memberMapper;
        this.contactService = contactService;
        this.hotMessageCache = hotMessageCache;
        this.rateLimitService = rateLimitService;
        this.eventPublisher = eventPublisher;
        this.meterRegistry = meterRegistry;
        this.objectMapper = objectMapper;
        this.moderationService = moderationService;
        this.messageRateLimitPerSecond = messageRateLimitPerSecond;
    }

    @Transactional
    public MessageResponse send(Long userId, Long conversationId, SendMessageRequest request) {
        String type = request.contentType().trim().toUpperCase();
        validateClientContent(userId, type, request.content());
        rateLimitService.check("rl:msg:" + userId, messageRateLimitPerSecond, Duration.ofSeconds(1));
        return sendInternal(userId, conversationId, type, request.content(), request.clientMsgId());
    }

    private void validateClientContent(Long userId, String type, String content) {
        if (Message.TYPE_TEXT.equals(type)) {
            if (content == null || content.isBlank()) {
                throw new BizException(ErrorCode.BAD_REQUEST, "消息内容不能为空");
            }
            moderationService.check(content);
            return;
        }
        if (Message.TYPE_IMAGE.equals(type) || Message.TYPE_FILE.equals(type)) {
            validateAttachment(userId, type, content);
            return;
        }
        throw new BizException(ErrorCode.BAD_REQUEST, "仅支持 TEXT / IMAGE / FILE 类型消息");
    }

    private void validateAttachment(Long userId, String type, String content) {
        JsonNode node;
        try {
            node = objectMapper.readTree(content);
        } catch (Exception ex) {
            throw new BizException(ErrorCode.BAD_REQUEST, "附件消息格式错误");
        }
        String objectKey = node.path("objectKey").asText("");
        String url = node.path("url").asText("");
        String fileName = node.path("fileName").asText("");
        String contentType = node.path("contentType").asText("");
        long sizeBytes = node.path("sizeBytes").asLong(0);

        String prefix = Message.TYPE_IMAGE.equals(type) ? "chat/images/" : "chat/files/";
        if (!objectKey.startsWith(prefix + userId + "/")) {
            throw new BizException(ErrorCode.FORBIDDEN, "只能发送自己上传的文件");
        }
        String expectedPath = "/api/v1/files/content?key="
                + URLEncoder.encode(objectKey, StandardCharsets.UTF_8);
        if (!url.equals(expectedPath) && !url.endsWith(expectedPath)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "附件地址不合法");
        }
        if (fileName.isBlank() || fileName.length() > 128) {
            throw new BizException(ErrorCode.BAD_REQUEST, "文件名不合法");
        }
        long maxBytes = Message.TYPE_IMAGE.equals(type) ? 5L * 1024 * 1024 : 20L * 1024 * 1024;
        if (sizeBytes <= 0 || sizeBytes > maxBytes) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    Message.TYPE_IMAGE.equals(type) ? "图片不能超过 5MB" : "文件不能超过 20MB");
        }
        if (Message.TYPE_IMAGE.equals(type) && !contentType.toLowerCase().startsWith("image/")) {
            throw new BizException(ErrorCode.BAD_REQUEST, "图片类型不合法");
        }
    }

    /**
     * 红包消息由服务端内部创建，客户端不能伪造 REDPACKET 类型。
     */
    @Transactional
    public MessageResponse sendRedPacket(Long senderId, Long conversationId, Long packetId, String contentJson) {
        return sendInternal(senderId, conversationId, Message.TYPE_REDPACKET,
                contentJson, "rp:" + packetId);
    }

    private MessageResponse sendInternal(Long userId, Long conversationId,
                                         String type, String content, String clientMsgId) {
        Conversation conversation = requireConversation(conversationId);
        requireMember(conversationId, userId);
        checkSingleConversationPermission(conversation, userId);

        Message existing = messageMapper.selectOne(
                new LambdaQueryWrapper<Message>()
                        .eq(Message::getSenderId, userId)
                        .eq(Message::getClientMsgId, clientMsgId));
        if (existing != null) {
            return MessageResponse.from(existing);
        }

        conversationMapper.incrementLastSeq(conversationId);
        Conversation updated = conversationMapper.selectById(conversationId);

        Message message = new Message();
        message.setConversationId(conversationId);
        message.setSeq(updated.getLastSeq());
        message.setSenderId(userId);
        message.setClientMsgId(clientMsgId);
        message.setType(type);
        message.setContent(content);
        message.setStatus(0);
        message.setCreatedAt(LocalDateTime.now());
        try {
            messageMapper.insert(message);
        } catch (DuplicateKeyException ex) {
            Message duplicate = messageMapper.selectOne(
                    new LambdaQueryWrapper<Message>()
                            .eq(Message::getSenderId, userId)
                            .eq(Message::getClientMsgId, clientMsgId));
            if (duplicate != null) {
                return MessageResponse.from(duplicate);
            }
            throw new BizException(ErrorCode.CONFLICT, "消息重复发送");
        }

        List<Long> memberIds = memberIds(conversationId);
        eventPublisher.publishEvent(new MessageSentEvent(
                conversationId,
                memberIds,
                message.getId(),
                userId,
                message.getSeq(),
                message.getType(),
                message.getContent(),
                message.getClientMsgId(),
                message.getCreatedAt().toString()
        ));
        meterRegistry.counter("hellochat.message.sent", "type", type).increment();
        return MessageResponse.from(message);
    }

    public HistoryResponse history(Long userId, Long conversationId, Long beforeSeq, int limit) {
        requireConversation(conversationId);
        requireMember(conversationId, userId);

        int size = Math.max(1, Math.min(limit, 50));
        boolean latestPage = beforeSeq == null || beforeSeq <= 0;
        if (latestPage) {
            List<MessageResponse> cached = hotMessageCache.latest(conversationId, size);
            if (!cached.isEmpty()) {
                Long nextBeforeSeq = cached.size() == size ? cached.get(0).seq() : null;
                return new HistoryResponse(cached, nextBeforeSeq);
            }
        }

        LambdaQueryWrapper<Message> wrapper = new LambdaQueryWrapper<Message>()
                .eq(Message::getConversationId, conversationId);
        if (!latestPage) {
            wrapper.lt(Message::getSeq, beforeSeq);
        }
        wrapper.orderByDesc(Message::getSeq).last("LIMIT " + size);

        List<Message> descending = messageMapper.selectList(wrapper);
        List<Message> ascending = new ArrayList<>(descending);
        Collections.reverse(ascending);
        Long nextBeforeSeq = ascending.size() == size ? ascending.get(0).getSeq() : null;
        List<MessageResponse> responses = ascending.stream()
                .map(MessageResponse::from)
                .toList();
        if (latestPage) {
            hotMessageCache.cacheAll(conversationId, responses);
        }
        return new HistoryResponse(responses, nextBeforeSeq);
    }

    @Transactional
    public void markRead(Long userId, Long conversationId, long seq) {
        Conversation conversation = requireConversation(conversationId);
        ConversationMember member = requireMember(conversationId, userId);
        long lastSeq = conversation.getLastSeq() == null ? 0L : conversation.getLastSeq();
        long target = Math.min(seq, lastSeq);
        long current = member.getLastReadSeq() == null ? 0L : member.getLastReadSeq();
        if (target > current) {
            member.setLastReadSeq(target);
            member.setUpdatedAt(LocalDateTime.now());
            memberMapper.updateById(member);
        }
    }

    /**
     * 离线消息增量同步：拉取 seq > afterSeq 的消息，按升序返回。
     */
    public SyncResponse sync(Long userId, Long conversationId, Long afterSeq, int limit) {
        Conversation conversation = requireConversation(conversationId);
        requireMember(conversationId, userId);

        int size = Math.max(1, Math.min(limit, 200));
        long cursor = afterSeq == null ? 0L : Math.max(0L, afterSeq);
        List<Message> messages = messageMapper.selectList(
                new LambdaQueryWrapper<Message>()
                        .eq(Message::getConversationId, conversationId)
                        .gt(Message::getSeq, cursor)
                        .orderByAsc(Message::getSeq)
                        .last("LIMIT " + size));

        List<MessageResponse> responses = messages.stream().map(MessageResponse::from).toList();
        long lastSeq = conversation.getLastSeq() == null ? 0L : conversation.getLastSeq();
        Long nextAfterSeq = responses.isEmpty() ? null : responses.get(responses.size() - 1).seq();
        boolean hasMore = nextAfterSeq != null && nextAfterSeq < lastSeq;
        return new SyncResponse(responses, lastSeq, hasMore, nextAfterSeq);
    }

    public List<Long> memberIds(Long conversationId) {
        return memberMapper.selectList(
                        new LambdaQueryWrapper<ConversationMember>()
                                .eq(ConversationMember::getConversationId, conversationId))
                .stream()
                .map(ConversationMember::getUserId)
                .toList();
    }

    public boolean isMember(Long conversationId, Long userId) {
        return memberMapper.selectCount(new LambdaQueryWrapper<ConversationMember>()
                .eq(ConversationMember::getConversationId, conversationId)
                .eq(ConversationMember::getUserId, userId)) > 0;
    }

    public String conversationType(Long conversationId) {
        return requireConversation(conversationId).getType();
    }

    public long memberCount(Long conversationId) {
        Long count = memberMapper.selectCount(new LambdaQueryWrapper<ConversationMember>()
                .eq(ConversationMember::getConversationId, conversationId));
        return count == null ? 0 : count;
    }

    /**
     * 判断用户是否在指定时间点之前已经是会话成员，用于红包“发送时成员快照”语义。
     */
    public boolean isMemberAt(Long conversationId, Long userId, LocalDateTime at) {
        ConversationMember member = memberMapper.selectOne(
                new LambdaQueryWrapper<ConversationMember>()
                        .eq(ConversationMember::getConversationId, conversationId)
                        .eq(ConversationMember::getUserId, userId));
        if (member == null) {
            return false;
        }
        return at == null || member.getCreatedAt() == null || !member.getCreatedAt().isAfter(at);
    }

    public Message getMessage(Long conversationId, Long messageId) {
        Message message = messageMapper.selectById(messageId);
        if (message == null || !message.getConversationId().equals(conversationId)) {
            return null;
        }
        return message;
    }

    private void checkSingleConversationPermission(Conversation conversation, Long userId) {
        if (!Conversation.TYPE_SINGLE.equals(conversation.getType())) {
            return;
        }
        ConversationMember other = memberMapper.selectOne(
                new LambdaQueryWrapper<ConversationMember>()
                        .eq(ConversationMember::getConversationId, conversation.getId())
                        .ne(ConversationMember::getUserId, userId)
                        .last("LIMIT 1"));
        if (other == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "会话成员不存在");
        }
        Long peerId = other.getUserId();
        if (!contactService.isFriend(userId, peerId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "对方已不是你的好友");
        }
        if (contactService.hasAnyBlock(userId, peerId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "存在拉黑关系，无法发送消息");
        }
    }

    private Conversation requireConversation(Long conversationId) {
        Conversation conversation = conversationMapper.selectById(conversationId);
        if (conversation == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "会话不存在");
        }
        return conversation;
    }

    private ConversationMember requireMember(Long conversationId, Long userId) {
        ConversationMember member = memberMapper.selectOne(
                new LambdaQueryWrapper<ConversationMember>()
                        .eq(ConversationMember::getConversationId, conversationId)
                        .eq(ConversationMember::getUserId, userId));
        if (member == null) {
            throw new BizException(ErrorCode.FORBIDDEN, "你不在该会话中");
        }
        return member;
    }
}
