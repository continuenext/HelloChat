package com.hellochat.message.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.event.MessageRecalledEvent;
import com.hellochat.common.event.MessageSentEvent;
import com.hellochat.common.event.MessagesDeletedEvent;
import com.hellochat.common.event.NotificationEvent;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.moderation.ContentModerationService;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.contact.application.ContactService;
import com.hellochat.message.api.dto.FavoriteResponse;
import com.hellochat.message.api.dto.ForwardMessageRequest;
import com.hellochat.message.api.dto.HistoryResponse;
import com.hellochat.message.api.dto.MessageResponse;
import com.hellochat.message.api.dto.SendMessageRequest;
import com.hellochat.message.api.dto.SyncResponse;
import com.hellochat.message.domain.Conversation;
import com.hellochat.message.domain.ConversationMember;
import com.hellochat.message.domain.Message;
import com.hellochat.message.domain.MessageAttachment;
import com.hellochat.message.domain.MessageFavorite;
import com.hellochat.message.domain.MessageUserDelete;
import com.hellochat.message.infrastructure.cache.HotMessageCache;
import com.hellochat.message.infrastructure.mapper.ConversationMapper;
import com.hellochat.message.infrastructure.mapper.ConversationMemberMapper;
import com.hellochat.message.infrastructure.mapper.MessageAttachmentMapper;
import com.hellochat.message.infrastructure.mapper.MessageFavoriteMapper;
import com.hellochat.message.infrastructure.mapper.MessageMapper;
import com.hellochat.message.infrastructure.mapper.MessageUserDeleteMapper;
import com.hellochat.user.application.UserService;
import com.hellochat.user.domain.User;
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
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

@Service
public class MessageService {

    private final MessageMapper messageMapper;
    private final MessageAttachmentMapper attachmentMapper;
    private final MessageUserDeleteMapper userDeleteMapper;
    private final MessageFavoriteMapper favoriteMapper;
    private final ConversationMapper conversationMapper;
    private final ConversationMemberMapper memberMapper;
    private final ContactService contactService;
    private final HotMessageCache hotMessageCache;
    private final RateLimitService rateLimitService;
    private final ApplicationEventPublisher eventPublisher;
    private final MeterRegistry meterRegistry;
    private final ObjectMapper objectMapper;
    private final ContentModerationService moderationService;
    private final UserService userService;
    private final int messageRateLimitPerSecond;
    private final int recallWindowSeconds;

    public MessageService(MessageMapper messageMapper,
                          MessageAttachmentMapper attachmentMapper,
                          MessageUserDeleteMapper userDeleteMapper,
                          MessageFavoriteMapper favoriteMapper,
                          ConversationMapper conversationMapper,
                          ConversationMemberMapper memberMapper,
                          ContactService contactService,
                          HotMessageCache hotMessageCache,
                          RateLimitService rateLimitService,
                          ApplicationEventPublisher eventPublisher,
                          MeterRegistry meterRegistry,
                          ObjectMapper objectMapper,
                          ContentModerationService moderationService,
                          UserService userService,
                          @Value("${app.rate-limit.message-per-second:20}") int messageRateLimitPerSecond,
                          @Value("${app.message.recall-window-seconds:120}") int recallWindowSeconds) {
        this.messageMapper = messageMapper;
        this.attachmentMapper = attachmentMapper;
        this.userDeleteMapper = userDeleteMapper;
        this.favoriteMapper = favoriteMapper;
        this.conversationMapper = conversationMapper;
        this.memberMapper = memberMapper;
        this.contactService = contactService;
        this.hotMessageCache = hotMessageCache;
        this.rateLimitService = rateLimitService;
        this.eventPublisher = eventPublisher;
        this.meterRegistry = meterRegistry;
        this.objectMapper = objectMapper;
        this.moderationService = moderationService;
        this.userService = userService;
        this.messageRateLimitPerSecond = messageRateLimitPerSecond;
        this.recallWindowSeconds = recallWindowSeconds;
    }

    @Transactional
    public MessageResponse send(Long userId, Long conversationId, SendMessageRequest request) {
        String type = request.contentType().trim().toUpperCase();
        validateClientContent(userId, type, request.content());
        rateLimitService.check("rl:msg:" + userId, messageRateLimitPerSecond, Duration.ofSeconds(1));
        return sendInternal(userId, conversationId, type, request.content(),
                request.clientMsgId(), request.quoteMessageId(), request.mentions(), null);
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
     * 为图片/文件消息建立 objectKey → 会话索引，下载时据此校验成员身份。
     */
    private void recordAttachment(Message message) {
        if (!Message.TYPE_IMAGE.equals(message.getType())
                && !Message.TYPE_FILE.equals(message.getType())) {
            return;
        }
        String prefix = Message.TYPE_IMAGE.equals(message.getType()) ? "chat/images/" : "chat/files/";
        String objectKey;
        try {
            objectKey = objectMapper.readTree(message.getContent()).path("objectKey").asText("");
        } catch (Exception ex) {
            throw new BizException(ErrorCode.BAD_REQUEST, "附件消息格式错误");
        }
        if (!objectKey.startsWith(prefix)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "附件地址不合法");
        }
        MessageAttachment attachment = new MessageAttachment();
        attachment.setMessageId(message.getId());
        attachment.setConversationId(message.getConversationId());
        attachment.setObjectKey(objectKey);
        attachment.setCreatedAt(LocalDateTime.now());
        try {
            attachmentMapper.insert(attachment);
        } catch (DuplicateKeyException ignored) {
            // 同一消息重试时保持幂等
        }
    }

    /**
     * 红包消息由服务端内部创建，客户端不能伪造 REDPACKET 类型。
     */
    @Transactional
    public MessageResponse sendRedPacket(Long senderId, Long conversationId, Long packetId, String contentJson) {
        return sendInternal(senderId, conversationId, Message.TYPE_REDPACKET,
                contentJson, "rp:" + packetId, null, null, null);
    }

    private MessageResponse sendInternal(Long userId, Long conversationId,
                                         String type, String content, String clientMsgId,
                                         Long quoteMessageId, List<Long> mentionedUserIds,
                                         Map<String, Object> forwardedFrom) {
        Conversation conversation = requireConversation(conversationId);
        ConversationMember member = requireMember(conversationId, userId);
        checkMute(conversation, member);
        checkSingleConversationPermission(conversation, userId);

        Message existing = messageMapper.selectOne(
                new LambdaQueryWrapper<Message>()
                        .eq(Message::getSenderId, userId)
                        .eq(Message::getClientMsgId, clientMsgId));
        if (existing != null) {
            return MessageResponse.from(existing);
        }

        Message quoted = null;
        if (quoteMessageId != null) {
            quoted = messageMapper.selectById(quoteMessageId);
            if (quoted == null || !quoted.getConversationId().equals(conversationId)) {
                throw new BizException(ErrorCode.BAD_REQUEST, "引用的消息不存在");
            }
            if (quoted.isRecalled()) {
                throw new BizException(ErrorCode.BAD_REQUEST, "不能引用已撤回的消息");
            }
        }

        List<Long> mentions = normalizeMentions(conversation, userId, mentionedUserIds);
        String extra = buildExtra(quoted, mentions, forwardedFrom);

        conversationMapper.incrementLastSeq(conversationId);
        Conversation updated = conversationMapper.selectById(conversationId);

        Message message = new Message();
        message.setConversationId(conversationId);
        message.setSeq(updated.getLastSeq());
        message.setSenderId(userId);
        message.setClientMsgId(clientMsgId);
        message.setType(type);
        message.setContent(content);
        message.setExtra(extra);
        message.setQuoteMessageId(quoteMessageId);
        message.setStatus(Message.STATUS_NORMAL);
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
        recordAttachment(message);

        // 新消息到达后恢复此前被用户删除/隐藏的会话
        memberMapper.update(null, new LambdaUpdateWrapper<ConversationMember>()
                .eq(ConversationMember::getConversationId, conversationId)
                .isNotNull(ConversationMember::getDeletedAt)
                .set(ConversationMember::getDeletedAt, null)
                .set(ConversationMember::getUpdatedAt, LocalDateTime.now()));

        List<Long> memberIds = memberIds(conversationId);
        eventPublisher.publishEvent(new MessageSentEvent(
                conversationId,
                memberIds,
                message.getId(),
                userId,
                message.getSeq(),
                message.getType(),
                message.getContent(),
                message.getExtra(),
                message.getClientMsgId(),
                message.getCreatedAt().toString()
        ));
        publishMentions(conversation, message, userId, mentions);
        meterRegistry.counter("hellochat.message.sent", "type", type).increment();
        return MessageResponse.from(message);
    }

    private List<Long> normalizeMentions(Conversation conversation, Long senderId,
                                         List<Long> mentionedUserIds) {
        if (mentionedUserIds == null || mentionedUserIds.isEmpty()) {
            return List.of();
        }
        if (!Conversation.TYPE_GROUP.equals(conversation.getType())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "只有群聊支持 @ 提醒");
        }
        Set<Long> unique = new LinkedHashSet<>();
        for (Long userId : mentionedUserIds) {
            if (userId == null || userId.equals(senderId)) {
                continue;
            }
            if (!isMember(conversation.getId(), userId)) {
                throw new BizException(ErrorCode.BAD_REQUEST, "@ 的用户不在群聊中");
            }
            unique.add(userId);
        }
        if (unique.size() > 20) {
            throw new BizException(ErrorCode.BAD_REQUEST, "一次最多 @ 20 人");
        }
        return new ArrayList<>(unique);
    }

    private String buildExtra(Message quoted, List<Long> mentions,
                              Map<String, Object> forwardedFrom) {
        Map<String, Object> extra = new LinkedHashMap<>();
        if (quoted != null) {
            Map<String, Object> quote = new LinkedHashMap<>();
            quote.put("messageId", String.valueOf(quoted.getId()));
            quote.put("senderId", String.valueOf(quoted.getSenderId()));
            quote.put("seq", quoted.getSeq());
            quote.put("type", quoted.getType());
            quote.put("snippet", messageSnippet(quoted));
            extra.put("quote", quote);
        }
        if (!mentions.isEmpty()) {
            extra.put("mentions", mentions.stream().map(String::valueOf).toList());
        }
        if (forwardedFrom != null) {
            extra.put("forwardedFrom", forwardedFrom);
        }
        if (extra.isEmpty()) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(extra);
        } catch (Exception ex) {
            throw new BizException(ErrorCode.BAD_REQUEST, "消息扩展信息格式错误");
        }
    }

    private String messageSnippet(Message message) {
        if (Message.TYPE_TEXT.equals(message.getType())) {
            String text = message.getContent() == null ? "" : message.getContent().trim().replaceAll("\\s+", " ");
            return text.length() > 80 ? text.substring(0, 80) + "…" : text;
        }
        if (Message.TYPE_IMAGE.equals(message.getType())) {
            return "[图片]";
        }
        if (Message.TYPE_FILE.equals(message.getType())) {
            try {
                String fileName = objectMapper.readTree(message.getContent()).path("fileName").asText("");
                return fileName.isBlank() ? "[文件]" : "[文件] " + fileName;
            } catch (Exception ignored) {
                return "[文件]";
            }
        }
        if (Message.TYPE_REDPACKET.equals(message.getType())) {
            return "[红包]";
        }
        return "[" + message.getType() + "]";
    }

    private void publishMentions(Conversation conversation, Message message,
                                 Long senderId, List<Long> mentions) {
        if (mentions.isEmpty()) {
            return;
        }
        String senderName = displayName(senderId);
        String conversationName = conversation.getName() == null || conversation.getName().isBlank()
                ? "群聊" : conversation.getName();
        String payload;
        try {
            payload = objectMapper.writeValueAsString(Map.of(
                    "conversationId", String.valueOf(conversation.getId()),
                    "messageId", String.valueOf(message.getId()),
                    "seq", message.getSeq()));
        } catch (Exception ex) {
            payload = String.valueOf(conversation.getId());
        }
        for (Long mention : mentions) {
            eventPublisher.publishEvent(new NotificationEvent(
                    mention,
                    NotificationEvent.GROUP_MENTION,
                    "有人@你",
                    senderName + " 在「" + conversationName + "」@了你",
                    payload));
        }
    }

    private String displayName(Long userId) {
        User user = userService.findByIdOrNull(userId);
        if (user == null) {
            return "用户";
        }
        return user.getNickname() == null || user.getNickname().isBlank()
                ? user.getUsername() : user.getNickname();
    }

    /**
     * 撤回自己在时间窗口内发送的消息；不删除原始记录，但对外 DTO 会遮蔽内容。
     */
    @Transactional
    public MessageResponse recall(Long userId, Long conversationId, Long messageId) {
        Conversation conversation = requireConversation(conversationId);
        requireMember(conversationId, userId);
        Message message = getMessage(conversationId, messageId);
        if (message == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "消息不存在");
        }
        if (!message.getSenderId().equals(userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "只能撤回自己发送的消息");
        }
        if (message.isRecalled()) {
            return MessageResponse.from(message);
        }
        if (Message.TYPE_REDPACKET.equals(message.getType())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "红包消息不能撤回");
        }
        LocalDateTime createdAt = message.getCreatedAt();
        if (createdAt != null
                && createdAt.plusSeconds(Math.max(1, recallWindowSeconds)).isBefore(LocalDateTime.now())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "已超过可撤回时间");
        }

        LocalDateTime now = LocalDateTime.now();
        message.setStatus(Message.STATUS_RECALLED);
        message.setRecalledAt(now);
        message.setRecalledBy(userId);
        messageMapper.updateById(message);

        List<Long> memberIds = memberIds(conversationId);
        eventPublisher.publishEvent(new MessageRecalledEvent(
                conversationId,
                memberIds,
                message.getId(),
                message.getSeq() == null ? 0L : message.getSeq(),
                userId,
                now.toString()));
        meterRegistry.counter("hellochat.message.recalled").increment();
        return MessageResponse.from(message);
    }

    /**
     * 转发消息到多个会话；附件只复用数据库中已存在的消息内容，不重新校验上传者。
     */
    @Transactional
    public List<MessageResponse> forward(Long userId, Long sourceConversationId,
                                         Long messageId, ForwardMessageRequest request) {
        requireConversation(sourceConversationId);
        requireMember(sourceConversationId, userId);
        Message source = getMessage(sourceConversationId, messageId);
        if (source == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "消息不存在");
        }
        if (source.isRecalled()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "不能转发已撤回的消息");
        }
        if (Message.TYPE_REDPACKET.equals(source.getType())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "红包消息不能转发");
        }

        Map<String, Object> forwardedFrom = new LinkedHashMap<>();
        forwardedFrom.put("messageId", String.valueOf(source.getId()));
        forwardedFrom.put("conversationId", String.valueOf(sourceConversationId));
        forwardedFrom.put("senderId", String.valueOf(source.getSenderId()));

        List<Long> targets = request.targetConversationIds().stream()
                .filter(java.util.Objects::nonNull)
                .distinct()
                .sorted()
                .toList();
        if (targets.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "至少选择一个目标会话");
        }
        List<MessageResponse> responses = new ArrayList<>();
        for (Long target : targets) {
            String clientMsgId = "fwd:" + request.requestId() + ":" + target;
            responses.add(sendInternal(
                    userId,
                    target,
                    source.getType(),
                    source.getContent(),
                    clientMsgId,
                    null,
                    null,
                    forwardedFrom));
        }
        return responses;
    }

    /**
     * 当前账号删除消息：只对本人生效，写删除标记供历史/同步过滤，并推送到该用户其他设备。
     */
    @Transactional
    public List<Long> deleteMessages(Long userId, Long conversationId, List<Long> messageIds) {
        requireConversation(conversationId);
        requireMember(conversationId, userId);
        List<Long> ids = messageIds == null ? List.of() : messageIds.stream()
                .filter(Objects::nonNull)
                .distinct()
                .limit(100)
                .toList();
        List<Long> deleted = new ArrayList<>();
        for (Long messageId : ids) {
            Message message = messageMapper.selectById(messageId);
            if (message == null || !conversationId.equals(message.getConversationId())) {
                continue;
            }
            MessageUserDelete tombstone = new MessageUserDelete();
            tombstone.setUserId(userId);
            tombstone.setConversationId(conversationId);
            tombstone.setMessageId(messageId);
            tombstone.setSeq(message.getSeq());
            tombstone.setCreatedAt(LocalDateTime.now());
            try {
                userDeleteMapper.insert(tombstone);
            } catch (DuplicateKeyException ignored) {
                // 已经删除过，保持幂等
            }
            deleted.add(messageId);
        }
        if (!deleted.isEmpty()) {
            eventPublisher.publishEvent(new MessagesDeletedEvent(userId, conversationId, deleted));
            meterRegistry.counter("hellochat.message.user_deleted")
                    .increment(deleted.size());
        }
        return deleted;
    }

    public Set<Long> userDeletedMessageIds(Long userId, Long conversationId) {
        return userDeleteMapper.selectList(new LambdaQueryWrapper<MessageUserDelete>()
                        .eq(MessageUserDelete::getUserId, userId)
                        .eq(MessageUserDelete::getConversationId, conversationId))
                .stream()
                .map(MessageUserDelete::getMessageId)
                .collect(java.util.stream.Collectors.toSet());
    }

    @Transactional
    public FavoriteResponse favorite(Long userId, Long conversationId, Long messageId) {
        Conversation conversation = requireConversation(conversationId);
        requireMember(conversationId, userId);
        Message message = getMessage(conversationId, messageId);
        if (message == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "消息不存在");
        }
        if (message.isRecalled()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "已撤回的消息不能收藏");
        }
        if (Message.TYPE_REDPACKET.equals(message.getType())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "红包消息不能收藏");
        }
        MessageFavorite existing = favoriteMapper.selectOne(new LambdaQueryWrapper<MessageFavorite>()
                .eq(MessageFavorite::getUserId, userId)
                .eq(MessageFavorite::getMessageId, messageId));
        if (existing != null) {
            return toFavoriteResponse(existing);
        }
        MessageFavorite favorite = new MessageFavorite();
        favorite.setUserId(userId);
        favorite.setConversationId(conversation.getId());
        favorite.setMessageId(messageId);
        favorite.setMessageType(message.getType());
        favorite.setContent(message.getContent());
        favorite.setExtra(message.getExtra());
        favorite.setSenderId(message.getSenderId());
        favorite.setSenderName(displayName(message.getSenderId()));
        favorite.setCreatedAt(LocalDateTime.now());
        try {
            favoriteMapper.insert(favorite);
        } catch (DuplicateKeyException ignored) {
            // 并发收藏，返回已存在记录
            MessageFavorite concurrent = favoriteMapper.selectOne(new LambdaQueryWrapper<MessageFavorite>()
                    .eq(MessageFavorite::getUserId, userId)
                    .eq(MessageFavorite::getMessageId, messageId));
            if (concurrent == null) {
                throw new BizException(ErrorCode.CONFLICT, "收藏失败，请重试");
            }
            return toFavoriteResponse(concurrent);
        }
        return toFavoriteResponse(favorite);
    }

    public List<FavoriteResponse> favorites(Long userId, int limit) {
        int size = Math.max(1, Math.min(limit, 100));
        return favoriteMapper.selectList(new LambdaQueryWrapper<MessageFavorite>()
                        .eq(MessageFavorite::getUserId, userId)
                        .orderByDesc(MessageFavorite::getCreatedAt)
                        .last("LIMIT " + size))
                .stream()
                .map(this::toFavoriteResponse)
                .toList();
    }

    @Transactional
    public void deleteFavorite(Long userId, Long favoriteId) {
        MessageFavorite favorite = favoriteMapper.selectById(favoriteId);
        if (favorite == null || !favorite.getUserId().equals(userId)) {
            throw new BizException(ErrorCode.NOT_FOUND, "收藏不存在");
        }
        favoriteMapper.deleteById(favoriteId);
    }

    private FavoriteResponse toFavoriteResponse(MessageFavorite favorite) {
        return new FavoriteResponse(
                favorite.getId(),
                favorite.getConversationId(),
                favorite.getMessageId(),
                favorite.getMessageType(),
                favorite.getContent(),
                favorite.getExtra(),
                favorite.getSenderId(),
                favorite.getSenderName(),
                favorite.getCreatedAt() == null ? null : favorite.getCreatedAt().toString());
    }

    public HistoryResponse history(Long userId, Long conversationId, Long beforeSeq, int limit) {
        requireConversation(conversationId);
        requireMember(conversationId, userId);

        int size = Math.max(1, Math.min(limit, 50));
        Set<Long> deletedIds = userDeletedMessageIds(userId, conversationId);
        boolean latestPage = beforeSeq == null || beforeSeq <= 0;
        if (latestPage) {
            List<MessageResponse> cached = hotMessageCache.latest(conversationId, size);
            if (!cached.isEmpty()) {
                Long nextBeforeSeq = cached.size() == size ? cached.get(0).seq() : null;
                List<MessageResponse> visible = cached.stream()
                        .filter(message -> !deletedIds.contains(message.id()))
                        .toList();
                return new HistoryResponse(visible, nextBeforeSeq);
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
        List<MessageResponse> allResponses = ascending.stream()
                .map(MessageResponse::from)
                .toList();
        if (latestPage) {
            hotMessageCache.cacheAll(conversationId, allResponses);
        }
        List<MessageResponse> responses = allResponses.stream()
                .filter(message -> !deletedIds.contains(message.id()))
                .toList();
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

        Set<Long> deletedIds = userDeletedMessageIds(userId, conversationId);
        List<MessageResponse> responses = messages.stream()
                .filter(message -> !deletedIds.contains(message.getId()))
                .map(MessageResponse::from)
                .toList();
        long lastSeq = conversation.getLastSeq() == null ? 0L : conversation.getLastSeq();
        Long nextAfterSeq = messages.isEmpty()
                ? null : messages.get(messages.size() - 1).getSeq();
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

    private void checkMute(Conversation conversation, ConversationMember member) {
        if (!Conversation.TYPE_GROUP.equals(conversation.getType())) {
            return;
        }
        String role = member.getRole() == null ? ConversationMember.ROLE_MEMBER : member.getRole();
        if (ConversationMember.ROLE_OWNER.equals(role) || ConversationMember.ROLE_ADMIN.equals(role)) {
            return;
        }
        if (conversation.getMuteAll() != null && conversation.getMuteAll() == 1) {
            throw new BizException(ErrorCode.FORBIDDEN, "群主已开启全员禁言");
        }
        if (member.getMuteUntil() != null && member.getMuteUntil().isAfter(LocalDateTime.now())) {
            throw new BizException(ErrorCode.FORBIDDEN, "你已被禁言，暂时不能发言");
        }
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
