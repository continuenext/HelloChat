package com.hellochat.ai.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.hellochat.ai.api.dto.CreateKbFolderRequest;
import com.hellochat.ai.api.dto.KbFolderResponse;
import com.hellochat.ai.api.dto.KbTreeResponse;
import com.hellochat.ai.domain.KbDocument;
import com.hellochat.ai.domain.KbFolder;
import com.hellochat.ai.domain.KnowledgeBase;
import com.hellochat.ai.infrastructure.mapper.KbDocumentMapper;
import com.hellochat.ai.infrastructure.mapper.KbFolderMapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.moderation.ContentModerationService;
import com.hellochat.common.ratelimit.RateLimitService;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 知识库文件夹：只做组织，不改变知识库的权限和向量索引边界。
 */
@Service
public class KbFolderService {

    private final KbFolderMapper folderMapper;
    private final KbDocumentMapper documentMapper;
    private final KbFolderPathResolver pathResolver;
    private final KnowledgeBaseService knowledgeBaseService;
    private final ContentModerationService moderationService;
    private final RateLimitService rateLimitService;

    public KbFolderService(KbFolderMapper folderMapper,
                           KbDocumentMapper documentMapper,
                           KbFolderPathResolver pathResolver,
                           KnowledgeBaseService knowledgeBaseService,
                           ContentModerationService moderationService,
                           RateLimitService rateLimitService) {
        this.folderMapper = folderMapper;
        this.documentMapper = documentMapper;
        this.pathResolver = pathResolver;
        this.knowledgeBaseService = knowledgeBaseService;
        this.moderationService = moderationService;
        this.rateLimitService = rateLimitService;
    }

    /**
     * 一次返回用户可读的所有知识库及其文件夹树，供“选择检索范围”弹层使用，
     * 避免前端为每个知识库单独请求一次。
     */
    public List<KbTreeResponse> treeForUser(Long userId) {
        return knowledgeBaseService.selectableKnowledgeBases(userId).stream()
                .map(kb -> new KbTreeResponse(
                        kb.getId(), kb.getName(), kb.getScope(), kb.getOwnerId(),
                        userId.equals(kb.getOwnerId()), tree(userId, kb.getId())))
                .toList();
    }

    /**
     * “我的知识库”只包含当前用户拥有的个人知识库；没有时自动创建默认库。
     */
    public List<KbTreeResponse> myTree(Long userId) {
        return knowledgeBaseService.personalKnowledgeBases(userId, true).stream()
                .map(kb -> new KbTreeResponse(
                        kb.getId(), kb.getName(), kb.getScope(), kb.getOwnerId(),
                        true, tree(userId, kb.getId())))
                .toList();
    }

    public List<KbFolderResponse> tree(Long userId, Long kbId) {
        knowledgeBaseService.requireReadableKnowledgeBase(userId, kbId);
        List<KbFolder> folders = folderMapper.selectList(new LambdaQueryWrapper<KbFolder>()
                .eq(KbFolder::getKbId, kbId)
                .orderByAsc(KbFolder::getName));
        Map<Long, Long> directCounts = new HashMap<>();
        for (KbDocument document : documentMapper.selectList(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .ne(KbDocument::getStatus, KbDocument.STATUS_DELETED))) {
            if (document.getFolderId() != null) {
                directCounts.merge(document.getFolderId(), 1L, Long::sum);
            }
        }
        Map<Long, KbFolder> byId = new HashMap<>();
        for (KbFolder folder : folders) {
            byId.put(folder.getId(), folder);
        }
        Map<Long, List<KbFolder>> children = new HashMap<>();
        List<KbFolder> roots = new ArrayList<>();
        for (KbFolder folder : folders) {
            Long parent = folder.getParentId();
            if (parent == null || parent <= 0 || !byId.containsKey(parent)) {
                roots.add(folder);
            } else {
                children.computeIfAbsent(parent, ignored -> new ArrayList<>()).add(folder);
            }
        }
        return roots.stream()
                .sorted(Comparator.comparing(KbFolder::getName))
                .map(folder -> toResponse(folder, byId, children, directCounts))
                .toList();
    }

    @Transactional
    public KbFolderResponse create(Long userId, Long kbId, CreateKbFolderRequest request) {
        knowledgeBaseService.requireWritableKnowledgeBase(userId, kbId);
        String name = normalizeName(request.name());
        moderationService.check(name);
        rateLimitService.check("rl:kb_folder:" + userId, 60, Duration.ofHours(1));

        long parentId = request.parentId() == null ? 0L : request.parentId();
        if (parentId > 0) {
            KbFolder parent = folderMapper.selectById(parentId);
            if (parent == null || !parent.getKbId().equals(kbId)) {
                throw new BizException(ErrorCode.BAD_REQUEST, "父文件夹不存在");
            }
        }
        int depth = pathResolver.depth(kbId, parentId) + 1;
        if (depth > KbFolder.MAX_DEPTH) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "文件夹最多支持 " + KbFolder.MAX_DEPTH + " 层");
        }
        KbFolder folder = new KbFolder();
        folder.setKbId(kbId);
        folder.setParentId(parentId);
        folder.setName(name);
        folder.setCreatedBy(userId);
        folder.setCreatedAt(LocalDateTime.now());
        folder.setUpdatedAt(LocalDateTime.now());
        try {
            folderMapper.insert(folder);
        } catch (DuplicateKeyException ex) {
            throw new BizException(ErrorCode.CONFLICT, "同一目录下已存在同名文件夹");
        }
        return new KbFolderResponse(folder.getId(), kbId, parentId, name,
                pathResolver.path(kbId, folder.getId()), depth, 0, List.of());
    }

    @Transactional
    public KbFolderResponse rename(Long userId, Long kbId, Long folderId, String newName) {
        knowledgeBaseService.requireWritableKnowledgeBase(userId, kbId);
        KbFolder folder = requireFolder(kbId, folderId);
        String name = normalizeName(newName);
        moderationService.check(name);
        folder.setName(name);
        folder.setUpdatedAt(LocalDateTime.now());
        try {
            folderMapper.updateById(folder);
        } catch (DuplicateKeyException ex) {
            throw new BizException(ErrorCode.CONFLICT, "同一目录下已存在同名文件夹");
        }
        return new KbFolderResponse(folder.getId(), kbId, folder.getParentId(), name,
                pathResolver.path(kbId, folder.getId()),
                pathResolver.depth(kbId, folder.getParentId()) + 1, 0, List.of());
    }

    @Transactional
    public void delete(Long userId, Long kbId, Long folderId) {
        knowledgeBaseService.requireWritableKnowledgeBase(userId, kbId);
        requireFolder(kbId, folderId);
        Long children = folderMapper.selectCount(new LambdaQueryWrapper<KbFolder>()
                .eq(KbFolder::getKbId, kbId)
                .eq(KbFolder::getParentId, folderId));
        if (children != null && children > 0) {
            throw new BizException(ErrorCode.CONFLICT, "请先删除子文件夹");
        }
        Long documents = documentMapper.selectCount(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getFolderId, folderId)
                .ne(KbDocument::getStatus, KbDocument.STATUS_DELETED));
        if (documents != null && documents > 0) {
            throw new BizException(ErrorCode.CONFLICT, "请先把文件夹里的文档移到其他目录");
        }
        folderMapper.deleteById(folderId);
    }

    private KbFolder requireFolder(Long kbId, Long folderId) {
        KbFolder folder = folderId == null ? null : folderMapper.selectById(folderId);
        if (folder == null || !folder.getKbId().equals(kbId)) {
            throw new BizException(ErrorCode.NOT_FOUND, "文件夹不存在");
        }
        return folder;
    }

    private String normalizeName(String value) {
        String name = value == null ? "" : value.trim();
        if (name.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "文件夹名称不能为空");
        }
        if (name.length() > 64) {
            throw new BizException(ErrorCode.BAD_REQUEST, "文件夹名称不能超过 64 字");
        }
        if (name.contains("/") || name.contains("\\") || name.contains("..")) {
            throw new BizException(ErrorCode.BAD_REQUEST, "文件夹名称不能包含 / \\ ..");
        }
        return name;
    }

    private KbFolderResponse toResponse(KbFolder folder,
                                        Map<Long, KbFolder> byId,
                                        Map<Long, List<KbFolder>> children,
                                        Map<Long, Long> directCounts) {
        List<KbFolderResponse> childResponses = children
                .getOrDefault(folder.getId(), List.of())
                .stream()
                .sorted(Comparator.comparing(KbFolder::getName))
                .map(child -> toResponse(child, byId, children, directCounts))
                .toList();
        return new KbFolderResponse(
                folder.getId(),
                folder.getKbId(),
                folder.getParentId(),
                folder.getName(),
                pathResolver.path(folder, byId),
                pathResolver.depth(folder, byId),
                directCounts.getOrDefault(folder.getId(), 0L),
                childResponses);
    }
}
