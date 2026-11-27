package com.hellochat.ai.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.ai.api.dto.AiChatTurn;
import com.hellochat.ai.api.dto.AiCitation;
import com.hellochat.ai.api.dto.AiConversationMessageResponse;
import com.hellochat.ai.api.dto.AiConversationResponse;
import com.hellochat.ai.domain.AiConversation;
import com.hellochat.ai.domain.AiMessage;
import com.hellochat.ai.domain.KbChatScope;
import com.hellochat.ai.infrastructure.mapper.AiConversationMapper;
import com.hellochat.ai.infrastructure.mapper.AiMessageMapper;
import com.hellochat.ai.infrastructure.mapper.KbChatScopeMapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.ratelimit.RateLimitService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * AI 多会话：hc_ai_conversation 是会话目录，hc_ai_message 是持久化历史。
 * 知识库范围仍复用 hc_ai_chat_scope.session_id（存会话 ID 字符串）。
 */
@Service
public class AiConversationService {

    private static final Logger log = LoggerFactory.getLogger(AiConversationService.class);
    private static final int MAX_TITLE = 100;
    private static final int PREVIEW_MAX = 120;

    private final AiConversationMapper conversationMapper;
    private final AiMessageMapper messageMapper;
    private final KbChatScopeMapper scopeMapper;
    private final ObjectMapper objectMapper;
    private final RateLimitService rateLimitService;

    public AiConversationService(AiConversationMapper conversationMapper,
                                 AiMessageMapper messageMapper,
                                 KbChatScopeMapper scopeMapper,
                                 ObjectMapper objectMapper,
                                 RateLimitService rateLimitService) {
        this.conversationMapper = conversationMapper;
        this.messageMapper = messageMapper;
        this.scopeMapper = scopeMapper;
        this.objectMapper = objectMapper;
        this.rateLimitService = rateLimitService;
    }

    public List<AiConversationResponse> list(Long userId, int limit) {
        int size = Math.max(1, Math.min(limit, 100));
        return conversationMapper.selectList(new LambdaQueryWrapper<AiConversation>()
                        .eq(AiConversation::getUserId, userId)
                        .eq(AiConversation::getStatus, AiConversation.STATUS_ACTIVE)
                        .orderByDesc(AiConversation::getLastMessageAt)
                        .orderByDesc(AiConversation::getCreatedAt)
                        .last("LIMIT " + size))
                .stream().map(this::toResponse).toList();
    }

    @Transactional
    public AiConversationResponse create(Long userId, String requestedTitle) {
        rateLimitService.check("rl:ai_conv_create:" + userId, 60, Duration.ofHours(1));
        String title = normalizeTitle(requestedTitle);
        AiConversation conversation = new AiConversation();
        conversation.setUserId(userId);
        conversation.setTitle(title == null ? AiConversation.DEFAULT_TITLE : title);
        conversation.setStatus(AiConversation.STATUS_ACTIVE);
        conversation.setCreatedAt(LocalDateTime.now());
        conversation.setUpdatedAt(LocalDateTime.now());
        conversationMapper.insert(conversation);
        return toResponse(conversation);
    }

    @Transactional
    public AiConversationResponse rename(Long userId, String sessionId, String title) {
        AiConversation conversation = requireOwned(userId, sessionId);
        String next = normalizeTitle(title);
        if (next == null) {
            throw new BizException(ErrorCode.BAD_REQUEST, "会话标题不能为空");
        }
        conversation.setTitle(next);
        conversation.setUpdatedAt(LocalDateTime.now());
        conversationMapper.updateById(conversation);
        return toResponse(conversation);
    }

    @Transactional
    public void delete(Long userId, String sessionId) {
        AiConversation conversation = requireOwned(userId, sessionId);
        conversation.setStatus(AiConversation.STATUS_DELETED);
        conversation.setUpdatedAt(LocalDateTime.now());
        conversationMapper.updateById(conversation);
        messageMapper.delete(new LambdaQueryWrapper<AiMessage>()
                .eq(AiMessage::getConversationId, conversation.getId()));
        scopeMapper.delete(new LambdaQueryWrapper<KbChatScope>()
                .eq(KbChatScope::getUserId, userId)
                .eq(KbChatScope::getSessionId, String.valueOf(conversation.getId())));
    }

    /**
     * 清空当前会话的消息，但保留会话本身。
     */
    @Transactional
    public void clearMessages(Long userId, String sessionId) {
        AiConversation conversation = requireOwned(userId, sessionId);
        messageMapper.delete(new LambdaQueryWrapper<AiMessage>()
                .eq(AiMessage::getConversationId, conversation.getId()));
        conversation.setLastMessagePreview(null);
        conversation.setLastMessageAt(null);
        conversation.setUpdatedAt(LocalDateTime.now());
        conversationMapper.updateById(conversation);
    }

    public List<AiConversationMessageResponse> messages(Long userId, String sessionId,
                                                        int limit, Long beforeId) {
        AiConversation conversation = requireOwned(userId, sessionId);
        int size = Math.max(1, Math.min(limit, 100));
        LambdaQueryWrapper<AiMessage> wrapper = new LambdaQueryWrapper<AiMessage>()
                .eq(AiMessage::getConversationId, conversation.getId())
                .orderByDesc(AiMessage::getId)
                .last("LIMIT " + size);
        if (beforeId != null && beforeId > 0) {
            wrapper.lt(AiMessage::getId, beforeId);
        }
        List<AiMessage> messages = new ArrayList<>(messageMapper.selectList(wrapper));
        Collections.reverse(messages);
        return messages.stream().map(this::toMessageResponseInternal).toList();
    }

    public List<AiChatTurn> historyTurns(Long userId, String sessionId, int limit) {
        AiConversation conversation = requireOwned(userId, sessionId);
        int size = Math.max(1, Math.min(limit, 50));
        List<AiMessage> messages = new ArrayList<>(messageMapper.selectList(
                new LambdaQueryWrapper<AiMessage>()
                        .eq(AiMessage::getConversationId, conversation.getId())
                        .orderByDesc(AiMessage::getId)
                        .last("LIMIT " + size)));
        Collections.reverse(messages);
        return messages.stream()
                .map(message -> new AiChatTurn(
                        AiMessage.ROLE_USER.equals(message.getRole()) ? "user" : "assistant",
                        message.getContent(),
                        message.getCreatedAt() == null ? null : message.getCreatedAt().toString()))
                .toList();
    }

    @Transactional
    public void appendUser(Long userId, String sessionId, String content,
                           String clientRequestId) {
        AiConversation conversation = requireOwned(userId, sessionId);
        String requestId = normalizeRequestId(clientRequestId);
        if (findMessage(conversation.getId(), AiMessage.ROLE_USER, requestId) != null) {
            return;
        }
        AiMessage message = new AiMessage();
        message.setConversationId(conversation.getId());
        message.setUserId(userId);
        message.setRole(AiMessage.ROLE_USER);
        message.setClientRequestId(requestId);
        message.setContent(content);
        message.setModelAvailable(1);
        message.setCreatedAt(LocalDateTime.now());
        try {
            messageMapper.insert(message);
        } catch (DuplicateKeyException ex) {
            // 同一个 clientRequestId 的重试：已有记录时直接返回
            if (findMessage(conversation.getId(), AiMessage.ROLE_USER, requestId) != null) {
                return;
            }
            throw ex;
        }
        if (AiConversation.DEFAULT_TITLE.equals(conversation.getTitle())
                || conversation.getTitle() == null || conversation.getTitle().isBlank()) {
            conversation.setTitle(titleFrom(content));
        }
        conversation.setLastMessagePreview(preview(content));
        conversation.setLastMessageAt(LocalDateTime.now());
        conversation.setUpdatedAt(LocalDateTime.now());
        conversationMapper.updateById(conversation);
    }

    @Transactional
    public AiMessage appendAssistant(Long userId, String sessionId, String content,
                                     List<AiCitation> citations, boolean modelAvailable,
                                     String clientRequestId) {
        AiConversation conversation = requireOwned(userId, sessionId);
        String requestId = normalizeRequestId(clientRequestId);
        AiMessage existing = findMessage(conversation.getId(), AiMessage.ROLE_ASSISTANT, requestId);
        if (existing != null) {
            return existing;
        }
        AiMessage message = new AiMessage();
        message.setConversationId(conversation.getId());
        message.setUserId(userId);
        message.setRole(AiMessage.ROLE_ASSISTANT);
        message.setClientRequestId(requestId);
        message.setContent(content);
        message.setModelAvailable(modelAvailable ? 1 : 0);
        message.setCitationsJson(serializeCitations(citations));
        message.setCreatedAt(LocalDateTime.now());
        try {
            messageMapper.insert(message);
        } catch (DuplicateKeyException ex) {
            AiMessage duplicate = findMessage(conversation.getId(), AiMessage.ROLE_ASSISTANT, requestId);
            if (duplicate != null) {
                return duplicate;
            }
            throw ex;
        }
        conversation.setLastMessagePreview(preview(content));
        conversation.setLastMessageAt(LocalDateTime.now());
        conversation.setUpdatedAt(LocalDateTime.now());
        conversationMapper.updateById(conversation);
        return message;
    }

    @Transactional
    public AiConversationMessageResponse setFeedback(Long userId, String sessionId,
                                                     Long messageId, String feedback) {
        AiConversation conversation = requireOwned(userId, sessionId);
        AiMessage message = messageMapper.selectOne(new LambdaQueryWrapper<AiMessage>()
                .eq(AiMessage::getId, messageId)
                .eq(AiMessage::getConversationId, conversation.getId())
                .eq(AiMessage::getRole, AiMessage.ROLE_ASSISTANT)
                .last("LIMIT 1"));
        if (message == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "消息不存在");
        }
        String value = normalizeFeedback(feedback);
        message.setFeedback(value);
        message.setFeedbackAt(value == null ? null : LocalDateTime.now());
        messageMapper.updateById(message);
        return toMessageResponseInternal(message);
    }

    /**
     * 取会话最后一条指定角色的消息，用于重新生成。
     */
    public AiMessage lastMessage(Long userId, String sessionId, String role) {
        AiConversation conversation = requireOwned(userId, sessionId);
        return messageMapper.selectOne(new LambdaQueryWrapper<AiMessage>()
                .eq(AiMessage::getConversationId, conversation.getId())
                .eq(AiMessage::getRole, role)
                .orderByDesc(AiMessage::getId)
                .last("LIMIT 1"));
    }

    /**
     * 只允许删除本会话的 assistant 消息；重新生成前清掉旧回答。
     */
    @Transactional
    public void deleteAssistantMessage(Long userId, String sessionId, Long messageId) {
        AiConversation conversation = requireOwned(userId, sessionId);
        messageMapper.delete(new LambdaQueryWrapper<AiMessage>()
                .eq(AiMessage::getId, messageId)
                .eq(AiMessage::getConversationId, conversation.getId())
                .eq(AiMessage::getRole, AiMessage.ROLE_ASSISTANT));
    }

    private String normalizeFeedback(String feedback) {
        if (feedback == null || feedback.isBlank() || "NONE".equalsIgnoreCase(feedback)) {
            return null;
        }
        String value = feedback.trim().toUpperCase();
        if (!"LIKE".equals(value) && !"DISLIKE".equals(value)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "feedback 不合法");
        }
        return value;
    }

    /**
     * 幂等查询：同一会话同一 clientRequestId 已经生成过回答时直接返回。
     */
    public AiMessage findAssistant(Long userId, String sessionId, String clientRequestId) {
        String requestId = normalizeRequestId(clientRequestId);
        if (requestId == null) {
            return null;
        }
        AiConversation conversation = requireOwned(userId, sessionId);
        return findMessage(conversation.getId(), AiMessage.ROLE_ASSISTANT, requestId);
    }

    public AiConversationMessageResponse toMessageResponse(AiMessage message) {
        return toMessageResponseInternal(message);
    }

    public AiConversation requireOwned(Long userId, String sessionId) {
        if (sessionId == null || sessionId.isBlank()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "请选择 AI 会话");
        }
        long conversationId;
        try {
            conversationId = Long.parseLong(sessionId.trim());
        } catch (NumberFormatException ex) {
            throw new BizException(ErrorCode.NOT_FOUND, "会话不存在");
        }
        AiConversation conversation = conversationMapper.selectOne(
                new LambdaQueryWrapper<AiConversation>()
                        .eq(AiConversation::getId, conversationId)
                        .eq(AiConversation::getUserId, userId)
                        .eq(AiConversation::getStatus, AiConversation.STATUS_ACTIVE)
                        .last("LIMIT 1"));
        if (conversation == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "会话不存在");
        }
        return conversation;
    }

    private AiMessage findMessage(Long conversationId, String role, String requestId) {
        if (requestId == null) {
            return null;
        }
        return messageMapper.selectOne(new LambdaQueryWrapper<AiMessage>()
                .eq(AiMessage::getConversationId, conversationId)
                .eq(AiMessage::getRole, role)
                .eq(AiMessage::getClientRequestId, requestId)
                .last("LIMIT 1"));
    }

    private String normalizeRequestId(String clientRequestId) {
        if (clientRequestId == null || clientRequestId.isBlank()) {
            return null;
        }
        String value = clientRequestId.trim();
        return value.length() > 64 ? value.substring(0, 64) : value;
    }

    private AiConversationResponse toResponse(AiConversation conversation) {
        return new AiConversationResponse(
                conversation.getId(),
                conversation.getTitle(),
                conversation.getLastMessagePreview(),
                conversation.getLastMessageAt() == null ? null : conversation.getLastMessageAt().toString(),
                conversation.getCreatedAt() == null ? null : conversation.getCreatedAt().toString(),
                conversation.getUpdatedAt() == null ? null : conversation.getUpdatedAt().toString());
    }

    private AiConversationMessageResponse toMessageResponseInternal(AiMessage message) {
        return new AiConversationMessageResponse(
                message.getId(),
                AiMessage.ROLE_USER.equals(message.getRole()) ? "user" : "assistant",
                message.getContent(),
                deserializeCitations(message.getCitationsJson()),
                message.getModelAvailable() == null || message.getModelAvailable() == 1,
                message.getCreatedAt() == null ? null : message.getCreatedAt().toString(),
                message.getFeedback());
    }

    private String normalizeTitle(String title) {
        if (title == null || title.isBlank()) {
            return null;
        }
        String value = title.trim().replaceAll("\\s+", " ");
        return value.length() > MAX_TITLE ? value.substring(0, MAX_TITLE) : value;
    }

    private String titleFrom(String content) {
        String text = content == null ? "" : content.trim().replaceAll("\\s+", " ");
        if (text.isEmpty()) {
            return AiConversation.DEFAULT_TITLE;
        }
        return text.length() > 24 ? text.substring(0, 24) + "…" : text;
    }

    private String preview(String content) {
        String text = content == null ? "" : content.trim().replaceAll("\\s+", " ");
        return text.length() > PREVIEW_MAX ? text.substring(0, PREVIEW_MAX) + "…" : text;
    }

    private String serializeCitations(List<AiCitation> citations) {
        if (citations == null || citations.isEmpty()) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(citations);
        } catch (Exception ex) {
            log.warn("AI citations serialize failed: {}", ex.getMessage());
            return null;
        }
    }

    private List<AiCitation> deserializeCitations(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<List<AiCitation>>() { });
        } catch (Exception ex) {
            return List.of();
        }
    }
}
