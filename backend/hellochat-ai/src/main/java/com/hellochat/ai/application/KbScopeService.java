package com.hellochat.ai.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.hellochat.ai.api.dto.KbFolderRef;
import com.hellochat.ai.api.dto.KbScopeItemRequest;
import com.hellochat.ai.api.dto.KbScopeItemResponse;
import com.hellochat.ai.api.dto.KbScopeRequest;
import com.hellochat.ai.api.dto.KbScopeResponse;
import com.hellochat.ai.domain.KbChatScope;
import com.hellochat.ai.domain.KbDocument;
import com.hellochat.ai.domain.KbFolder;
import com.hellochat.ai.domain.KnowledgeBase;
import com.hellochat.ai.infrastructure.mapper.KbChatScopeMapper;
import com.hellochat.ai.infrastructure.mapper.KbDocumentMapper;
import com.hellochat.ai.infrastructure.mapper.KbFolderMapper;
import com.hellochat.ai.infrastructure.mapper.KnowledgeBaseMapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * AI 对话的知识库检索范围。
 *
 * <p>没有保存过范围时使用默认范围：用户自己的个人知识库 + 可读的全局知识库；
 * 群知识库必须由用户显式选择，避免个人对话意外检索到群资料。</p>
 */
@Service
public class KbScopeService {

    private static final Logger log = LoggerFactory.getLogger(KbScopeService.class);
    private static final Pattern SESSION_PATTERN = Pattern.compile("[A-Za-z0-9_-]{1,64}");
    private static final int MAX_ITEMS = 20;
    private static final int MAX_FOLDERS_PER_ITEM = 200;

    private final KbChatScopeMapper scopeMapper;
    private final KbFolderMapper folderMapper;
    private final KbDocumentMapper documentMapper;
    private final KnowledgeBaseMapper kbMapper;
    private final KbFolderPathResolver pathResolver;
    private final KnowledgeBaseService knowledgeBaseService;
    private final ObjectMapper objectMapper;

    public KbScopeService(KbChatScopeMapper scopeMapper,
                          KbFolderMapper folderMapper,
                          KbDocumentMapper documentMapper,
                          KnowledgeBaseMapper kbMapper,
                          KbFolderPathResolver pathResolver,
                          KnowledgeBaseService knowledgeBaseService,
                          ObjectMapper objectMapper) {
        this.scopeMapper = scopeMapper;
        this.folderMapper = folderMapper;
        this.documentMapper = documentMapper;
        this.kbMapper = kbMapper;
        this.pathResolver = pathResolver;
        this.knowledgeBaseService = knowledgeBaseService;
        this.objectMapper = objectMapper;
    }

    public KbScopeResponse get(Long userId, String sessionId) {
        String session = normalizeSession(sessionId);
        StoredScope stored = load(userId, session);
        if (stored == null) {
            List<StoredItem> defaults = defaultItems(userId);
            return new KbScopeResponse(session, true, toResponses(defaults));
        }
        List<StoredItem> valid = sanitize(userId, stored.items());
        return new KbScopeResponse(session, false, toResponses(valid));
    }

    @Transactional
    public KbScopeResponse save(Long userId, KbScopeRequest request) {
        String session = normalizeSession(request.sessionId());
        List<StoredItem> items = normalizeRequest(userId, request.items());
        String json = serialize(items);
        KbChatScope existing = scopeMapper.selectOne(new LambdaQueryWrapper<KbChatScope>()
                .eq(KbChatScope::getUserId, userId)
                .eq(KbChatScope::getSessionId, session));
        if (existing == null) {
            KbChatScope scope = new KbChatScope();
            scope.setUserId(userId);
            scope.setSessionId(session);
            scope.setScopeJson(json);
            scope.setUpdatedAt(LocalDateTime.now());
            try {
                scopeMapper.insert(scope);
            } catch (DuplicateKeyException ex) {
                update(userId, session, json);
            }
        } else {
            existing.setScopeJson(json);
            existing.setUpdatedAt(LocalDateTime.now());
            scopeMapper.updateById(existing);
        }
        return new KbScopeResponse(session, false, toResponses(items));
    }

    @Transactional
    public void reset(Long userId, String sessionId) {
        String session = normalizeSession(sessionId);
        scopeMapper.delete(new LambdaQueryWrapper<KbChatScope>()
                .eq(KbChatScope::getUserId, userId)
                .eq(KbChatScope::getSessionId, session));
    }

    /**
     * 供对话检索使用：返回最终文档集合；显式范围为空时返回空集合，不回退到全部知识库。
     */
    public ResolvedScope resolve(Long userId, String sessionId) {
        String session = normalizeSession(sessionId);
        StoredScope stored = load(userId, session);
        boolean defaultScope = stored == null;
        List<StoredItem> items = defaultScope ? defaultItems(userId) : sanitize(userId, stored.items());
        Set<Long> documentIds = new LinkedHashSet<>();
        for (StoredItem item : items) {
            documentIds.addAll(documentIds(userId, item));
        }
        return new ResolvedScope(defaultScope, List.copyOf(documentIds), toResponses(items));
    }

    private Set<Long> documentIds(Long userId, StoredItem item) {
        Set<Long> result = new LinkedHashSet<>();
        if (item.wholeKb()) {
            for (KbDocument document : documentMapper.selectList(new LambdaQueryWrapper<KbDocument>()
                    .eq(KbDocument::getKbId, item.kbId())
                    .ne(KbDocument::getStatus, KbDocument.STATUS_DELETED))) {
                result.add(document.getId());
            }
            return result;
        }
        Set<Long> folderIds = pathResolver.withDescendants(item.kbId(), item.folderIds());
        if (folderIds.isEmpty()) {
            return result;
        }
        for (KbDocument document : documentMapper.selectList(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, item.kbId())
                .in(KbDocument::getFolderId, folderIds)
                .ne(KbDocument::getStatus, KbDocument.STATUS_DELETED))) {
            result.add(document.getId());
        }
        return result;
    }

    private List<StoredItem> defaultItems(Long userId) {
        List<StoredItem> items = new ArrayList<>();
        for (KnowledgeBase kb : knowledgeBaseService.selectableKnowledgeBases(userId)) {
            boolean personalOwned = KnowledgeBase.SCOPE_PERSONAL.equals(kb.getScope())
                    && userId.equals(kb.getOwnerId());
            boolean global = KnowledgeBase.SCOPE_GLOBAL.equals(kb.getScope());
            if (personalOwned || global) {
                items.add(new StoredItem(kb.getId(), true, List.of()));
            }
        }
        return items;
    }

    private List<StoredItem> normalizeRequest(Long userId, List<KbScopeItemRequest> requests) {
        if (requests == null || requests.isEmpty()) {
            return List.of();
        }
        if (requests.size() > MAX_ITEMS) {
            throw new BizException(ErrorCode.BAD_REQUEST, "一次最多选择 " + MAX_ITEMS + " 个知识库");
        }
        Map<Long, KbScopeItemRequest> unique = new HashMap<>();
        for (KbScopeItemRequest item : requests) {
            if (item == null || item.kbId() == null) {
                continue;
            }
            unique.putIfAbsent(item.kbId(), item);
        }
        Map<Long, KnowledgeBase> selectable = new HashMap<>();
        for (KnowledgeBase kb : knowledgeBaseService.selectableKnowledgeBases(userId)) {
            selectable.put(kb.getId(), kb);
        }
        List<StoredItem> result = new ArrayList<>();
        for (KbScopeItemRequest item : unique.values()) {
            if (!selectable.containsKey(item.kbId())) {
                throw new BizException(ErrorCode.FORBIDDEN, "无权选择该知识库");
            }
            List<Long> folderIds = item.folderIds() == null ? List.of() : item.folderIds().stream()
                    .filter(java.util.Objects::nonNull)
                    .distinct()
                    .limit(MAX_FOLDERS_PER_ITEM)
                    .toList();
            boolean wholeKb = folderIds.isEmpty();
            if (!wholeKb) {
                for (Long folderId : folderIds) {
                    KbFolder folder = folderMapper.selectById(folderId);
                    if (folder == null || !folder.getKbId().equals(item.kbId())) {
                        throw new BizException(ErrorCode.BAD_REQUEST, "文件夹不属于该知识库");
                    }
                }
            }
            result.add(new StoredItem(item.kbId(), wholeKb, wholeKb ? List.of() : folderIds));
        }
        return result;
    }

    private List<StoredItem> sanitize(Long userId, List<StoredItem> items) {
        List<KnowledgeBase> selectable = knowledgeBaseService.selectableKnowledgeBases(userId);
        Map<Long, KnowledgeBase> byId = new HashMap<>();
        for (KnowledgeBase kb : selectable) {
            byId.put(kb.getId(), kb);
        }
        List<StoredItem> result = new ArrayList<>();
        for (StoredItem item : items) {
            KnowledgeBase kb = byId.get(item.kbId());
            if (kb == null) {
                continue;
            }
            if (item.wholeKb()) {
                result.add(item);
                continue;
            }
            Set<Long> existing = new LinkedHashSet<>();
            for (Long folderId : item.folderIds()) {
                KbFolder folder = folderMapper.selectById(folderId);
                if (folder != null && folder.getKbId().equals(item.kbId())) {
                    existing.add(folderId);
                }
            }
            if (!existing.isEmpty()) {
                result.add(new StoredItem(item.kbId(), false, List.copyOf(existing)));
            }
        }
        return result;
    }

    private List<KbScopeItemResponse> toResponses(List<StoredItem> items) {
        List<KbScopeItemResponse> responses = new ArrayList<>();
        for (StoredItem item : items) {
            KnowledgeBase kb = kbMapper.selectById(item.kbId());
            if (kb == null || !KnowledgeBase.STATUS_ACTIVE.equals(kb.getStatus())) {
                continue;
            }
            List<KbFolderRef> folders = new ArrayList<>();
            if (!item.wholeKb()) {
                Map<Long, KbFolder> byId = pathResolver.folders(kb.getId());
                for (Long folderId : item.folderIds()) {
                    KbFolder folder = byId.get(folderId);
                    if (folder != null) {
                        folders.add(new KbFolderRef(folderId, folder.getName(),
                                pathResolver.path(folder, byId)));
                    }
                }
                folders.sort(Comparator.comparing(KbFolderRef::path));
            }
            responses.add(new KbScopeItemResponse(kb.getId(), kb.getName(), kb.getScope(),
                    item.wholeKb(), folders));
        }
        return responses;
    }

    private StoredScope load(Long userId, String sessionId) {
        KbChatScope scope = scopeMapper.selectOne(new LambdaQueryWrapper<KbChatScope>()
                .eq(KbChatScope::getUserId, userId)
                .eq(KbChatScope::getSessionId, sessionId));
        if (scope == null) {
            return null;
        }
        try {
            JsonNode root = objectMapper.readTree(scope.getScopeJson());
            JsonNode items = root.path("items");
            List<StoredItem> result = new ArrayList<>();
            if (items.isArray()) {
                for (JsonNode node : items) {
                    long kbId = node.path("kbId").asLong(0);
                    if (kbId <= 0) {
                        continue;
                    }
                    boolean wholeKb = node.path("wholeKb").asBoolean(false);
                    List<Long> folderIds = new ArrayList<>();
                    for (JsonNode folder : node.path("folderIds")) {
                        long folderId = folder.asLong(0);
                        if (folderId > 0) {
                            folderIds.add(folderId);
                        }
                    }
                    if (wholeKb || !folderIds.isEmpty()) {
                        result.add(new StoredItem(kbId, wholeKb, folderIds));
                    }
                }
            }
            return new StoredScope(result);
        } catch (Exception ex) {
            log.warn("parse AI chat scope failed: userId={}, session={}, error={}",
                    userId, sessionId, ex.getMessage());
            return null;
        }
    }

    private String serialize(List<StoredItem> items) {
        ObjectNode root = objectMapper.createObjectNode();
        ArrayNode array = root.putArray("items");
        for (StoredItem item : items) {
            ObjectNode node = array.addObject();
            node.put("kbId", item.kbId());
            node.put("wholeKb", item.wholeKb());
            ArrayNode folders = node.putArray("folderIds");
            for (Long folderId : item.folderIds()) {
                folders.add(folderId);
            }
        }
        try {
            return objectMapper.writeValueAsString(root);
        } catch (Exception ex) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "保存检索范围失败");
        }
    }

    private void update(Long userId, String session, String json) {
        scopeMapper.update(null, new LambdaUpdateWrapper<KbChatScope>()
                .eq(KbChatScope::getUserId, userId)
                .eq(KbChatScope::getSessionId, session)
                .set(KbChatScope::getScopeJson, json)
                .set(KbChatScope::getUpdatedAt, LocalDateTime.now()));
    }

    private String normalizeSession(String sessionId) {
        if (sessionId == null || sessionId.isBlank()) {
            return "default";
        }
        String value = sessionId.trim();
        if (!SESSION_PATTERN.matcher(value).matches()) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "sessionId 只能包含字母、数字、下划线、短横线");
        }
        return value;
    }

    public record ResolvedScope(boolean defaultScope, List<Long> documentIds,
                                List<KbScopeItemResponse> items) {
    }

    private record StoredScope(List<StoredItem> items) {
    }

    private record StoredItem(Long kbId, boolean wholeKb, List<Long> folderIds) {
    }
}
