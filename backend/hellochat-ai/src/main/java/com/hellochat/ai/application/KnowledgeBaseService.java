package com.hellochat.ai.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import com.hellochat.ai.api.dto.AiCitation;
import com.hellochat.ai.api.dto.KbAclRequest;
import com.hellochat.ai.api.dto.KbAclResponse;
import com.hellochat.ai.api.dto.KbChunkResponse;
import com.hellochat.ai.api.dto.KbCreateRequest;
import com.hellochat.ai.api.dto.KbDocumentResponse;
import com.hellochat.ai.api.dto.KbDocumentVersionResponse;
import com.hellochat.ai.api.dto.KbResponse;
import com.hellochat.ai.api.dto.KbUpdateRequest;
import com.hellochat.ai.domain.KbAcl;
import com.hellochat.ai.domain.KbChunk;
import com.hellochat.ai.domain.KbDocument;
import com.hellochat.ai.domain.KbDocumentVersion;
import com.hellochat.ai.domain.KbFolder;
import com.hellochat.ai.domain.KbIngestJob;
import com.hellochat.ai.domain.KnowledgeBase;
import com.hellochat.ai.infrastructure.AiDocumentStorage;
import com.hellochat.ai.infrastructure.mapper.KbAclMapper;
import com.hellochat.ai.infrastructure.mapper.KbChunkMapper;
import com.hellochat.ai.infrastructure.mapper.KbDocumentMapper;
import com.hellochat.ai.infrastructure.mapper.KbDocumentVersionMapper;
import com.hellochat.ai.infrastructure.mapper.KbFolderMapper;
import com.hellochat.ai.infrastructure.mapper.KbIngestJobMapper;
import com.hellochat.ai.infrastructure.mapper.KnowledgeBaseMapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.group.domain.Group;
import com.hellochat.group.domain.GroupMember;
import com.hellochat.group.infrastructure.mapper.GroupMapper;
import com.hellochat.group.infrastructure.mapper.GroupMemberMapper;
import com.hellochat.user.application.UserService;
import com.hellochat.user.domain.User;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.security.MessageDigest;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@Service
public class KnowledgeBaseService {

    private static final long MAX_DOCUMENT_BYTES = 20L * 1024 * 1024;

    private final KnowledgeBaseMapper kbMapper;
    private final KbDocumentMapper documentMapper;
    private final KbChunkMapper chunkMapper;
    private final KbIngestJobMapper jobMapper;
    private final KbAclMapper aclMapper;
    private final KbDocumentVersionMapper versionMapper;
    private final KbFolderMapper folderMapper;
    private final KbFolderPathResolver folderPaths;
    private final GroupMapper groupMapper;
    private final GroupMemberMapper groupMemberMapper;
    private final AiDocumentStorage storage;
    private final RagService ragService;
    private final UserService userService;
    private final RateLimitService rateLimitService;

    public KnowledgeBaseService(KnowledgeBaseMapper kbMapper,
                                KbDocumentMapper documentMapper,
                                KbChunkMapper chunkMapper,
                                KbIngestJobMapper jobMapper,
                                KbAclMapper aclMapper,
                                KbDocumentVersionMapper versionMapper,
                                KbFolderMapper folderMapper,
                                KbFolderPathResolver folderPaths,
                                GroupMapper groupMapper,
                                GroupMemberMapper groupMemberMapper,
                                AiDocumentStorage storage,
                                RagService ragService,
                                UserService userService,
                                RateLimitService rateLimitService) {
        this.kbMapper = kbMapper;
        this.documentMapper = documentMapper;
        this.chunkMapper = chunkMapper;
        this.jobMapper = jobMapper;
        this.aclMapper = aclMapper;
        this.versionMapper = versionMapper;
        this.folderMapper = folderMapper;
        this.folderPaths = folderPaths;
        this.groupMapper = groupMapper;
        this.groupMemberMapper = groupMemberMapper;
        this.storage = storage;
        this.ragService = ragService;
        this.userService = userService;
        this.rateLimitService = rateLimitService;
    }

    public boolean isAdmin(Long userId) {
        return userService.isAdmin(userId);
    }

    public List<KbResponse> list(Long userId) {
        PermissionContext context = permissionContext(userId);
        List<KnowledgeBase> bases = kbMapper.selectList(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getStatus, KnowledgeBase.STATUS_ACTIVE)
                .orderByDesc(KnowledgeBase::getUpdatedAt));
        Map<Long, String> groupNames = groupNames(bases);
        return bases.stream()
                .filter(kb -> canRead(kb, context))
                // 管理端也不默认列出其他用户的个人知识库
                .filter(kb -> !context.admin()
                        || !KnowledgeBase.SCOPE_PERSONAL.equals(kb.getScope())
                        || userId.equals(kb.getOwnerId()))
                .map(kb -> toResponse(kb, context, groupNames))
                .toList();
    }

    @Transactional
    public KbResponse create(Long userId, KbCreateRequest request) {
        String name = request.name().trim();
        if (name.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "知识库名称不能为空");
        }
        boolean admin = isAdmin(userId);
        String scope = normalizeScope(request.scope(), admin);
        rateLimitService.check("rl:kb_create:" + userId, 20, Duration.ofHours(1));
        KnowledgeBase kb = new KnowledgeBase();
        kb.setName(name);
        kb.setDescription(request.description() == null ? null : request.description().trim());
        kb.setOwnerId(userId);
        kb.setScope(scope);
        if (KnowledgeBase.SCOPE_GLOBAL.equals(scope)) {
            kb.setVisibility(normalizeGlobalVisibility(request.visibility()));
        } else if (KnowledgeBase.SCOPE_PERSONAL.equals(scope)) {
            kb.setVisibility(KnowledgeBase.VISIBILITY_PRIVATE);
        } else {
            requireGroupManager(request.groupId(), userId);
            kb.setGroupId(request.groupId());
            kb.setVisibility(KnowledgeBase.VISIBILITY_GROUP);
        }
        kb.setStatus(KnowledgeBase.STATUS_ACTIVE);
        kb.setCreatedAt(LocalDateTime.now());
        kb.setUpdatedAt(LocalDateTime.now());
        try {
            kbMapper.insert(kb);
        } catch (DuplicateKeyException ex) {
            throw new BizException(ErrorCode.CONFLICT, "你已经创建过同名知识库");
        }
        return toResponse(kb, permissionContext(userId), groupNames(List.of(kb)));
    }

    @Transactional
    public KbResponse update(Long userId, Long kbId, KbUpdateRequest request) {
        PermissionContext context = permissionContext(userId);
        KnowledgeBase kb = requireManagedKb(kbId, context);
        if (request.name() != null) {
            String name = request.name().trim();
            if (name.isEmpty()) {
                throw new BizException(ErrorCode.BAD_REQUEST, "知识库名称不能为空");
            }
            kb.setName(name);
        }
        if (request.description() != null) {
            kb.setDescription(request.description().trim());
        }
        if (request.visibility() != null) {
            if (!KnowledgeBase.SCOPE_GLOBAL.equals(kb.getScope())) {
                throw new BizException(ErrorCode.BAD_REQUEST, "个人/群知识库不支持修改可见性");
            }
            kb.setVisibility(normalizeGlobalVisibility(request.visibility()));
        }
        kb.setUpdatedAt(LocalDateTime.now());
        try {
            kbMapper.updateById(kb);
        } catch (DuplicateKeyException ex) {
            throw new BizException(ErrorCode.CONFLICT, "你已经创建过同名知识库");
        }
        return toResponse(kb, context, groupNames(List.of(kb)));
    }

    @Transactional
    public void delete(Long userId, Long kbId) {
        PermissionContext context = permissionContext(userId);
        KnowledgeBase kb = requireManagedKb(kbId, context);
        ragService.deleteKnowledgeBase(kbId);
        List<KbDocument> documents = documentMapper.selectList(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId));
        Set<String> objects = new HashSet<>();
        List<Long> documentIds = new ArrayList<>();
        for (KbDocument document : documents) {
            documentIds.add(document.getId());
            if (!KbDocument.STATUS_DELETED.equals(document.getStatus())) {
                document.setStatus(KbDocument.STATUS_DELETED);
                document.setUpdatedAt(LocalDateTime.now());
                documentMapper.updateById(document);
            }
            if (document.getObjectKey() != null) {
                objects.add(document.getObjectKey());
            }
            List<KbDocumentVersion> versions = versionMapper.selectList(
                    new LambdaQueryWrapper<KbDocumentVersion>()
                            .eq(KbDocumentVersion::getDocumentId, document.getId()));
            for (KbDocumentVersion version : versions) {
                if (version.getObjectKey() != null) {
                    objects.add(version.getObjectKey());
                }
            }
        }
        if (!documentIds.isEmpty()) {
            jobMapper.delete(new LambdaQueryWrapper<KbIngestJob>()
                    .in(KbIngestJob::getDocumentId, documentIds));
        }
        objects.forEach(storage::delete);
        chunkMapper.delete(new LambdaQueryWrapper<KbChunk>().eq(KbChunk::getKbId, kbId));
        versionMapper.delete(new LambdaQueryWrapper<KbDocumentVersion>()
                .eq(KbDocumentVersion::getKbId, kbId));
        folderMapper.delete(new LambdaQueryWrapper<KbFolder>().eq(KbFolder::getKbId, kbId));
        aclMapper.delete(new LambdaQueryWrapper<KbAcl>().eq(KbAcl::getKbId, kbId));
        kb.setStatus(KnowledgeBase.STATUS_DELETED);
        kb.setUpdatedAt(LocalDateTime.now());
        kbMapper.updateById(kb);
    }

    public List<KbDocumentResponse> listDocuments(Long userId, Long kbId) {
        PermissionContext context = permissionContext(userId);
        requireReadableKb(kbId, context);
        Map<Long, KbFolder> folders = folderPaths.folders(kbId);
        return documentMapper.selectList(new LambdaQueryWrapper<KbDocument>()
                        .eq(KbDocument::getKbId, kbId)
                        .ne(KbDocument::getStatus, KbDocument.STATUS_DELETED)
                        .orderByDesc(KbDocument::getCreatedAt))
                .stream().map(document -> toDocumentResponse(document, folders)).toList();
    }

    /**
     * 移动文档到另一个文件夹（folderId 为 null/0 表示根目录）。只改 folder_id，不重建索引。
     */
    @Transactional
    public KbDocumentResponse moveDocument(Long userId, Long kbId, Long documentId, Long folderId) {
        PermissionContext context = permissionContext(userId);
        requireWritableKb(kbId, context);
        KbDocument document = requireDocument(kbId, documentId);
        document.setFolderId(normalizeFolderId(kbId, folderId));
        document.setUpdatedAt(LocalDateTime.now());
        documentMapper.updateById(document);
        return toDocumentResponse(document);
    }

    @Transactional
    public KbDocumentResponse uploadDocument(Long userId, Long kbId, MultipartFile file,
                                             String title, Long folderId) {
        PermissionContext context = permissionContext(userId);
        KnowledgeBase kb = requireWritableKb(kbId, context);
        Long targetFolderId = normalizeFolderId(kbId, folderId);
        UploadedFile upload = readUpload(file, userId);
        Long duplicate = documentMapper.selectCount(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getContentHash, upload.hash())
                .ne(KbDocument::getStatus, KbDocument.STATUS_DELETED));
        if (duplicate != null && duplicate > 0) {
            throw new BizException(ErrorCode.CONFLICT, "相同内容的文档已存在");
        }

        Long documentId = IdWorker.getId();
        String objectKey = objectKey(kb.getId(), documentId, upload.sourceType());
        storage.put(objectKey, upload.data(), upload.mimeType());
        KbDocument document = new KbDocument();
        document.setId(documentId);
        document.setKbId(kbId);
        document.setFolderId(targetFolderId);
        document.setTitle(normalizeTitle(title, upload.fileName()));
        document.setFileName(upload.fileName());
        document.setSourceType(upload.sourceType());
        document.setObjectKey(objectKey);
        document.setMimeType(upload.mimeType());
        document.setSizeBytes((long) upload.data().length);
        document.setContentHash(upload.hash());
        document.setVersion(1);
        document.setStatus(KbDocument.STATUS_PENDING);
        document.setChunkCount(0);
        document.setCreatedBy(userId);
        document.setCreatedAt(LocalDateTime.now());
        document.setUpdatedAt(LocalDateTime.now());
        try {
            documentMapper.insert(document);
            insertVersion(document);
            enqueue(document.getId(), KbIngestJob.TYPE_INGEST);
        } catch (Exception ex) {
            storage.delete(objectKey);
            throw ex;
        }
        return toDocumentResponse(document);
    }

    /**
     * 上传新版本：旧版本原文与切片元数据保留，当前文档指针切到新版本并重新入库。
     */
    @Transactional
    public KbDocumentResponse uploadNewVersion(Long userId, Long kbId, Long documentId,
                                               MultipartFile file, String title) {
        PermissionContext context = permissionContext(userId);
        requireWritableKb(kbId, context);
        KbDocument document = requireDocument(kbId, documentId);
        ensureDocumentIdle(document);
        UploadedFile upload = readUpload(file, userId);
        if (upload.hash().equals(document.getContentHash())) {
            throw new BizException(ErrorCode.CONFLICT, "新版本内容与当前版本相同");
        }
        Long duplicate = documentMapper.selectCount(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getContentHash, upload.hash())
                .eq(KbDocument::getStatus, KbDocument.STATUS_READY)
                .ne(KbDocument::getId, documentId));
        if (duplicate != null && duplicate > 0) {
            throw new BizException(ErrorCode.CONFLICT, "相同内容的文档已存在");
        }
        snapshotCurrent(document);
        int nextVersion = currentVersion(document) + 1;
        String objectKey = objectKey(kbId, documentId, upload.sourceType());
        storage.put(objectKey, upload.data(), upload.mimeType());
        try {
            document.setTitle(normalizeTitle(title, upload.fileName()));
            document.setFileName(upload.fileName());
            document.setSourceType(upload.sourceType());
            document.setObjectKey(objectKey);
            document.setMimeType(upload.mimeType());
            document.setSizeBytes((long) upload.data().length);
            document.setContentHash(upload.hash());
            document.setVersion(nextVersion);
            document.setStatus(KbDocument.STATUS_PENDING);
            document.setErrorMessage(null);
            document.setChunkCount(0);
            document.setCreatedBy(userId);
            document.setUpdatedAt(LocalDateTime.now());
            documentMapper.updateById(document);
            insertVersion(document, LocalDateTime.now());
            enqueue(documentId, KbIngestJob.TYPE_INGEST);
        } catch (Exception ex) {
            storage.delete(objectKey);
            throw ex;
        }
        return toDocumentResponse(document);
    }

    @Transactional
    public KbDocumentResponse restoreVersion(Long userId, Long kbId, Long documentId, int version) {
        PermissionContext context = permissionContext(userId);
        requireWritableKb(kbId, context);
        KbDocument document = requireDocument(kbId, documentId);
        ensureDocumentIdle(document);
        KbDocumentVersion selected = versionMapper.selectOne(
                new LambdaQueryWrapper<KbDocumentVersion>()
                        .eq(KbDocumentVersion::getDocumentId, documentId)
                        .eq(KbDocumentVersion::getVersion, version));
        if (selected == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "文档版本不存在");
        }
        if (version == currentVersion(document)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "该版本已经是当前版本");
        }
        if (!KbDocument.STATUS_READY.equals(selected.getStatus())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "只能恢复已就绪的历史版本");
        }
        byte[] data = storage.read(selected.getObjectKey());
        snapshotCurrent(document);
        int nextVersion = currentVersion(document) + 1;
        String objectKey = objectKey(kbId, documentId, selected.getSourceType());
        storage.put(objectKey, data, selected.getMimeType());
        try {
            document.setTitle(selected.getTitle());
            document.setFileName(selected.getFileName());
            document.setSourceType(selected.getSourceType());
            document.setObjectKey(objectKey);
            document.setMimeType(selected.getMimeType());
            document.setSizeBytes(selected.getSizeBytes());
            document.setContentHash(selected.getContentHash());
            document.setVersion(nextVersion);
            document.setStatus(KbDocument.STATUS_PENDING);
            document.setErrorMessage(null);
            document.setChunkCount(0);
            document.setCreatedBy(userId);
            document.setUpdatedAt(LocalDateTime.now());
            documentMapper.updateById(document);
            insertVersion(document, LocalDateTime.now());
            enqueue(documentId, KbIngestJob.TYPE_INGEST);
        } catch (Exception ex) {
            storage.delete(objectKey);
            throw ex;
        }
        return toDocumentResponse(document);
    }

    public List<KbDocumentVersionResponse> listVersions(Long userId, Long kbId, Long documentId) {
        PermissionContext context = permissionContext(userId);
        requireReadableKb(kbId, context);
        KbDocument document = requireDocument(kbId, documentId);
        int current = currentVersion(document);
        return versionMapper.selectList(new LambdaQueryWrapper<KbDocumentVersion>()
                        .eq(KbDocumentVersion::getDocumentId, documentId)
                        .orderByDesc(KbDocumentVersion::getVersion))
                .stream()
                .map(version -> new KbDocumentVersionResponse(
                        version.getId(),
                        version.getVersion(),
                        version.getTitle(),
                        version.getFileName(),
                        version.getSourceType(),
                        version.getSizeBytes() == null ? 0 : version.getSizeBytes(),
                        version.getStatus(),
                        version.getErrorMessage(),
                        version.getChunkCount() == null ? 0 : version.getChunkCount(),
                        version.getVersion() != null && version.getVersion() == current,
                        version.getCreatedAt() == null ? null : version.getCreatedAt().toString()))
                .toList();
    }

    @Transactional
    public void deleteDocument(Long userId, Long kbId, Long documentId) {
        PermissionContext context = permissionContext(userId);
        requireWritableKb(kbId, context);
        KbDocument document = requireDocument(kbId, documentId);
        document.setStatus(KbDocument.STATUS_DELETED);
        document.setUpdatedAt(LocalDateTime.now());
        documentMapper.updateById(document);
        ragService.deleteDocument(documentId);
        chunkMapper.delete(new LambdaQueryWrapper<KbChunk>()
                .eq(KbChunk::getDocumentId, documentId));
        List<KbDocumentVersion> versions = versionMapper.selectList(
                new LambdaQueryWrapper<KbDocumentVersion>()
                        .eq(KbDocumentVersion::getDocumentId, documentId));
        Set<String> objects = new HashSet<>();
        if (document.getObjectKey() != null) {
            objects.add(document.getObjectKey());
        }
        versions.forEach(version -> {
            if (version.getObjectKey() != null) {
                objects.add(version.getObjectKey());
            }
        });
        objects.forEach(storage::delete);
        versionMapper.delete(new LambdaQueryWrapper<KbDocumentVersion>()
                .eq(KbDocumentVersion::getDocumentId, documentId));
        jobMapper.delete(new LambdaQueryWrapper<KbIngestJob>()
                .eq(KbIngestJob::getDocumentId, documentId));
    }

    @Transactional
    public KbDocumentResponse reindexDocument(Long userId, Long kbId, Long documentId) {
        PermissionContext context = permissionContext(userId);
        requireWritableKb(kbId, context);
        KbDocument document = requireDocument(kbId, documentId);
        ensureDocumentIdle(document);
        document.setStatus(KbDocument.STATUS_PENDING);
        document.setErrorMessage(null);
        document.setChunkCount(0);
        document.setUpdatedAt(LocalDateTime.now());
        documentMapper.updateById(document);
        // 重建期间不再返回旧切片；失败时保留 FAILED 状态供管理员重试
        ragService.deleteDocument(documentId);
        chunkMapper.delete(new LambdaQueryWrapper<KbChunk>()
                .eq(KbChunk::getDocumentId, documentId));
        updateVersionStatus(document, KbDocument.STATUS_PENDING, null);
        enqueue(documentId, KbIngestJob.TYPE_REINDEX);
        return toDocumentResponse(document);
    }

    public List<KbChunkResponse> listChunks(Long userId, Long kbId, Long documentId) {
        PermissionContext context = permissionContext(userId);
        requireReadableKb(kbId, context);
        requireDocument(kbId, documentId);
        return chunkMapper.selectList(new LambdaQueryWrapper<KbChunk>()
                        .eq(KbChunk::getDocumentId, documentId)
                        .orderByAsc(KbChunk::getChunkIndex))
                .stream()
                .map(chunk -> new KbChunkResponse(
                        chunk.getChunkIndex(),
                        chunk.getPageNo(),
                        chunk.getSectionTitle(),
                        chunk.getContent()))
                .toList();
    }

    public List<AiCitation> searchForUser(Long userId, String query, int maxResults) {
        List<Long> kbIds = accessibleKbIds(userId);
        return ragService.searchInKbs(query, kbIds, maxResults);
    }

    public List<AiCitation> searchInKb(Long userId, Long kbId, String query, int maxResults) {
        requireReadableKb(kbId, permissionContext(userId));
        return ragService.searchInKbs(query, List.of(kbId), maxResults);
    }

    public List<Long> accessibleKbIds(Long userId) {
        return readableKnowledgeBases(userId).stream().map(KnowledgeBase::getId).toList();
    }

    /**
     * 普通用户的“我的知识库”：没有个人库时自动创建一个，避免用户先理解“创建知识库”。
     */
    public List<KnowledgeBase> personalKnowledgeBases(Long userId, boolean createIfEmpty) {
        List<KnowledgeBase> bases = kbMapper.selectList(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getOwnerId, userId)
                .eq(KnowledgeBase::getScope, KnowledgeBase.SCOPE_PERSONAL)
                .eq(KnowledgeBase::getStatus, KnowledgeBase.STATUS_ACTIVE)
                .orderByAsc(KnowledgeBase::getCreatedAt));
        if (!bases.isEmpty() || !createIfEmpty) {
            return bases;
        }
        return List.of(createDefaultPersonalKb(userId));
    }

    private KnowledgeBase createDefaultPersonalKb(Long userId) {
        KnowledgeBase existing = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                .eq(KnowledgeBase::getOwnerId, userId)
                .eq(KnowledgeBase::getScope, KnowledgeBase.SCOPE_PERSONAL)
                .eq(KnowledgeBase::getName, "我的知识库")
                .last("LIMIT 1"));
        if (existing != null) {
            if (!KnowledgeBase.STATUS_ACTIVE.equals(existing.getStatus())) {
                existing.setStatus(KnowledgeBase.STATUS_ACTIVE);
                existing.setUpdatedAt(LocalDateTime.now());
                kbMapper.updateById(existing);
            }
            return existing;
        }
        KnowledgeBase kb = new KnowledgeBase();
        kb.setName("我的知识库");
        kb.setDescription("个人资料与文件夹");
        kb.setOwnerId(userId);
        kb.setScope(KnowledgeBase.SCOPE_PERSONAL);
        kb.setVisibility(KnowledgeBase.VISIBILITY_PRIVATE);
        kb.setStatus(KnowledgeBase.STATUS_ACTIVE);
        kb.setCreatedAt(LocalDateTime.now());
        kb.setUpdatedAt(LocalDateTime.now());
        try {
            kbMapper.insert(kb);
            return kb;
        } catch (DuplicateKeyException ex) {
            KnowledgeBase raced = kbMapper.selectOne(new LambdaQueryWrapper<KnowledgeBase>()
                    .eq(KnowledgeBase::getOwnerId, userId)
                    .eq(KnowledgeBase::getScope, KnowledgeBase.SCOPE_PERSONAL)
                    .eq(KnowledgeBase::getName, "我的知识库"));
            if (raced != null) {
                return raced;
            }
            throw new BizException(ErrorCode.CONFLICT, "创建个人知识库失败，请重试");
        }
    }

    public List<KnowledgeBase> readableKnowledgeBases(Long userId) {
        PermissionContext context = permissionContext(userId);
        return kbMapper.selectList(new LambdaQueryWrapper<KnowledgeBase>()
                        .eq(KnowledgeBase::getStatus, KnowledgeBase.STATUS_ACTIVE)
                        .orderByDesc(KnowledgeBase::getUpdatedAt))
                .stream()
                .filter(kb -> canRead(kb, context))
                .toList();
    }

    /**
     * 可作为“对话检索范围”的知识库。管理员也不应默认看到其他用户的个人库；
     * 管理页面使用 list()，不走这里。
     */
    public List<KnowledgeBase> selectableKnowledgeBases(Long userId) {
        List<KnowledgeBase> readable = readableKnowledgeBases(userId);
        if (!isAdmin(userId)) {
            return readable;
        }
        PermissionContext context = permissionContext(userId);
        return readable.stream()
                .filter(kb -> {
                    if (KnowledgeBase.SCOPE_GLOBAL.equals(kb.getScope())) {
                        return true;
                    }
                    if (KnowledgeBase.SCOPE_PERSONAL.equals(kb.getScope())) {
                        return userId.equals(kb.getOwnerId());
                    }
                    return KnowledgeBase.SCOPE_GROUP.equals(kb.getScope())
                            && kb.getGroupId() != null
                            && context.groupRoles().containsKey(kb.getGroupId());
                })
                .toList();
    }

    /**
     * 供文件夹、检索范围等模块复用同一套权限判断。
     */
    public KnowledgeBase requireReadableKnowledgeBase(Long userId, Long kbId) {
        return requireReadableKb(kbId, permissionContext(userId));
    }

    public KnowledgeBase requireWritableKnowledgeBase(Long userId, Long kbId) {
        return requireWritableKb(kbId, permissionContext(userId));
    }

    public List<KbAclResponse> listAcl(Long userId, Long kbId) {
        PermissionContext context = permissionContext(userId);
        requireManagedKb(kbId, context);
        return aclMapper.selectList(new LambdaQueryWrapper<KbAcl>()
                        .eq(KbAcl::getKbId, kbId)
                        .orderByDesc(KbAcl::getCreatedAt))
                .stream()
                .map(acl -> {
                    User user = userService.findByIdOrNull(acl.getUserId());
                    return new KbAclResponse(
                            acl.getUserId(),
                            user == null ? null : user.getUsername(),
                            user == null ? null : user.getNickname(),
                            acl.getPermission(),
                            acl.getCreatedAt() == null ? null : acl.getCreatedAt().toString());
                })
                .toList();
    }

    @Transactional
    public KbAclResponse grantAcl(Long userId, Long kbId, KbAclRequest request) {
        PermissionContext context = permissionContext(userId);
        KnowledgeBase kb = requireManagedKb(kbId, context);
        String permission = normalizePermission(request.permission());
        User target = userService.findByUsername(request.username().trim());
        if (target == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "用户不存在");
        }
        if (target.getId().equals(kb.getOwnerId())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "知识库所有者已拥有全部权限");
        }
        KbAcl acl = aclMapper.selectOne(new LambdaQueryWrapper<KbAcl>()
                .eq(KbAcl::getKbId, kbId)
                .eq(KbAcl::getUserId, target.getId()));
        if (acl == null) {
            acl = new KbAcl();
            acl.setKbId(kbId);
            acl.setUserId(target.getId());
            acl.setPermission(permission);
            acl.setCreatedBy(userId);
            acl.setCreatedAt(LocalDateTime.now());
            try {
                aclMapper.insert(acl);
            } catch (DuplicateKeyException ex) {
                throw new BizException(ErrorCode.CONFLICT, "该用户已有授权");
            }
        } else {
            acl.setPermission(permission);
            aclMapper.updateById(acl);
        }
        return new KbAclResponse(target.getId(), target.getUsername(), target.getNickname(),
                acl.getPermission(), acl.getCreatedAt() == null ? null : acl.getCreatedAt().toString());
    }

    @Transactional
    public void revokeAcl(Long userId, Long kbId, Long targetUserId) {
        PermissionContext context = permissionContext(userId);
        KnowledgeBase kb = requireManagedKb(kbId, context);
        if (targetUserId != null && targetUserId.equals(kb.getOwnerId())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "不能移除知识库所有者的权限");
        }
        aclMapper.delete(new LambdaQueryWrapper<KbAcl>()
                .eq(KbAcl::getKbId, kbId)
                .eq(KbAcl::getUserId, targetUserId));
    }

    private void enqueue(Long documentId, String type) {
        KbIngestJob job = new KbIngestJob();
        job.setDocumentId(documentId);
        job.setType(type);
        job.setStatus(KbIngestJob.STATUS_PENDING);
        job.setAttempts(0);
        job.setNextRetryAt(LocalDateTime.now());
        job.setCreatedAt(LocalDateTime.now());
        job.setUpdatedAt(LocalDateTime.now());
        jobMapper.insert(job);
    }

    private PermissionContext permissionContext(Long userId) {
        boolean admin = isAdmin(userId);
        Map<Long, String> groupRoles = new HashMap<>();
        for (GroupMember member : groupMemberMapper.selectList(new LambdaQueryWrapper<GroupMember>()
                .eq(GroupMember::getUserId, userId))) {
            groupRoles.put(member.getGroupId(), member.getRole());
        }
        Map<Long, String> aclPermissions = new HashMap<>();
        for (KbAcl acl : aclMapper.selectList(new LambdaQueryWrapper<KbAcl>()
                .eq(KbAcl::getUserId, userId))) {
            aclPermissions.put(acl.getKbId(), acl.getPermission());
        }
        return new PermissionContext(admin, userId, groupRoles, aclPermissions);
    }

    private boolean canRead(KnowledgeBase kb, PermissionContext context) {
        if (context.admin() || kb.getOwnerId() != null
                && kb.getOwnerId().equals(context.userId())) {
            return true;
        }
        if (context.aclPermissions().containsKey(kb.getId())) {
            return true;
        }
        if (KnowledgeBase.SCOPE_GLOBAL.equals(kb.getScope())
                && KnowledgeBase.VISIBILITY_PUBLIC.equals(kb.getVisibility())) {
            return true;
        }
        return KnowledgeBase.SCOPE_GROUP.equals(kb.getScope())
                && kb.getGroupId() != null
                && context.groupRoles().containsKey(kb.getGroupId());
    }

    private boolean canWrite(KnowledgeBase kb, PermissionContext context) {
        if (canManage(kb, context)) {
            return true;
        }
        return KbAcl.PERMISSION_WRITE.equals(context.aclPermissions().get(kb.getId()));
    }

    private boolean canManage(KnowledgeBase kb, PermissionContext context) {
        if (context.admin() || kb.getOwnerId() != null
                && kb.getOwnerId().equals(context.userId())) {
            return true;
        }
        if (KbAcl.PERMISSION_MANAGE.equals(context.aclPermissions().get(kb.getId()))) {
            return true;
        }
        if (KnowledgeBase.SCOPE_GROUP.equals(kb.getScope()) && kb.getGroupId() != null) {
            String role = context.groupRoles().get(kb.getGroupId());
            return GroupMember.ROLE_OWNER.equals(role) || GroupMember.ROLE_ADMIN.equals(role);
        }
        return false;
    }

    private KnowledgeBase requireManagedKb(Long kbId, PermissionContext context) {
        KnowledgeBase kb = activeKb(kbId);
        if (!canManage(kb, context)) {
            throw new BizException(ErrorCode.FORBIDDEN, "无权管理该知识库");
        }
        return kb;
    }

    private KnowledgeBase requireWritableKb(Long kbId, PermissionContext context) {
        KnowledgeBase kb = activeKb(kbId);
        if (!canWrite(kb, context)) {
            throw new BizException(ErrorCode.FORBIDDEN, "无权编辑该知识库");
        }
        return kb;
    }

    private KnowledgeBase requireReadableKb(Long kbId, PermissionContext context) {
        KnowledgeBase kb = activeKb(kbId);
        if (!canRead(kb, context)) {
            throw new BizException(ErrorCode.FORBIDDEN, "无权访问该知识库");
        }
        return kb;
    }

    private KnowledgeBase activeKb(Long kbId) {
        KnowledgeBase kb = kbMapper.selectById(kbId);
        if (kb == null || !KnowledgeBase.STATUS_ACTIVE.equals(kb.getStatus())) {
            throw new BizException(ErrorCode.NOT_FOUND, "知识库不存在");
        }
        return kb;
    }

    private void requireGroupManager(Long groupId, Long userId) {
        if (groupId == null) {
            throw new BizException(ErrorCode.BAD_REQUEST, "群知识库必须指定 groupId");
        }
        Group group = groupMapper.selectById(groupId);
        if (group == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "群组不存在");
        }
        GroupMember member = groupMemberMapper.selectOne(new LambdaQueryWrapper<GroupMember>()
                .eq(GroupMember::getGroupId, groupId)
                .eq(GroupMember::getUserId, userId));
        if (member == null || (!GroupMember.ROLE_OWNER.equals(member.getRole())
                && !GroupMember.ROLE_ADMIN.equals(member.getRole()))) {
            throw new BizException(ErrorCode.FORBIDDEN, "只有群主或管理员可以创建群知识库");
        }
    }

    private KbDocument requireDocument(Long kbId, Long documentId) {
        KbDocument document = documentMapper.selectById(documentId);
        if (document == null || !document.getKbId().equals(kbId)
                || KbDocument.STATUS_DELETED.equals(document.getStatus())) {
            throw new BizException(ErrorCode.NOT_FOUND, "文档不存在");
        }
        return document;
    }

    private void ensureDocumentIdle(KbDocument document) {
        if (KbDocument.STATUS_PENDING.equals(document.getStatus())
                || KbDocument.STATUS_PROCESSING.equals(document.getStatus())) {
            throw new BizException(ErrorCode.CONFLICT, "文档正在处理中");
        }
        Long activeJobs = jobMapper.selectCount(new LambdaQueryWrapper<KbIngestJob>()
                .eq(KbIngestJob::getDocumentId, document.getId())
                .in(KbIngestJob::getStatus, KbIngestJob.STATUS_PENDING, KbIngestJob.STATUS_RUNNING));
        if (activeJobs != null && activeJobs > 0) {
            throw new BizException(ErrorCode.CONFLICT, "文档正在处理中");
        }
    }

    private int currentVersion(KbDocument document) {
        return document.getVersion() == null ? 1 : document.getVersion();
    }

    private void snapshotCurrent(KbDocument document) {
        Long exists = versionMapper.selectCount(new LambdaQueryWrapper<KbDocumentVersion>()
                .eq(KbDocumentVersion::getDocumentId, document.getId())
                .eq(KbDocumentVersion::getVersion, currentVersion(document)));
        if (exists == null || exists == 0) {
            insertVersion(document);
        }
    }

    private void insertVersion(KbDocument document) {
        insertVersion(document, document.getCreatedAt());
    }

    private void insertVersion(KbDocument document, LocalDateTime createdAt) {
        KbDocumentVersion version = new KbDocumentVersion();
        version.setDocumentId(document.getId());
        version.setKbId(document.getKbId());
        version.setVersion(currentVersion(document));
        version.setTitle(document.getTitle());
        version.setFileName(document.getFileName());
        version.setSourceType(document.getSourceType());
        version.setObjectKey(document.getObjectKey());
        version.setMimeType(document.getMimeType());
        version.setSizeBytes(document.getSizeBytes() == null ? 0 : document.getSizeBytes());
        version.setContentHash(document.getContentHash());
        version.setStatus(document.getStatus());
        version.setErrorMessage(document.getErrorMessage());
        version.setChunkCount(document.getChunkCount() == null ? 0 : document.getChunkCount());
        version.setCreatedBy(document.getCreatedBy());
        version.setCreatedAt(createdAt == null ? LocalDateTime.now() : createdAt);
        versionMapper.insert(version);
    }

    private void updateVersionStatus(KbDocument document, String status, String error) {
        KbDocumentVersion version = versionMapper.selectOne(new LambdaQueryWrapper<KbDocumentVersion>()
                .eq(KbDocumentVersion::getDocumentId, document.getId())
                .eq(KbDocumentVersion::getVersion, currentVersion(document)));
        if (version != null) {
            version.setStatus(status);
            version.setErrorMessage(error);
            version.setChunkCount(document.getChunkCount() == null ? 0 : document.getChunkCount());
            versionMapper.updateById(version);
        }
    }

    private Map<Long, String> groupNames(List<KnowledgeBase> bases) {
        List<Long> ids = bases.stream()
                .map(KnowledgeBase::getGroupId)
                .filter(java.util.Objects::nonNull)
                .distinct()
                .toList();
        if (ids.isEmpty()) {
            return Map.of();
        }
        Map<Long, String> names = new HashMap<>();
        for (Group group : groupMapper.selectBatchIds(ids)) {
            names.put(group.getId(), group.getName());
        }
        return names;
    }

    private UploadedFile readUpload(MultipartFile file, Long userId) {
        if (file == null || file.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "文件不能为空");
        }
        if (file.getSize() > MAX_DOCUMENT_BYTES) {
            throw new BizException(ErrorCode.BAD_REQUEST, "文档不能超过 20MB");
        }
        rateLimitService.check("rl:kb_upload:" + userId, 60, Duration.ofHours(1));
        String fileName = sanitizeFileName(file.getOriginalFilename());
        String sourceType = sourceType(fileName);
        byte[] data;
        try {
            data = file.getBytes();
        } catch (Exception ex) {
            throw new BizException(ErrorCode.BAD_REQUEST, "读取上传文件失败");
        }
        validateMagic(sourceType, data);
        return new UploadedFile(fileName, sourceType, data, sha256(data), mimeOf(sourceType));
    }

    private String normalizeTitle(String title, String fileName) {
        String value = title == null || title.isBlank() ? stripExtension(fileName) : title.trim();
        return value.length() > 200 ? value.substring(0, 200) : value;
    }

    private String objectKey(Long kbId, Long documentId, String sourceType) {
        return "ai-docs/" + kbId + "/" + documentId + "/"
                + UUID.randomUUID().toString().replace("-", "") + "." + extensionOf(sourceType);
    }

    private String normalizeScope(String value, boolean admin) {
        String scope = value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
        if (scope.isEmpty()) {
            return admin ? KnowledgeBase.SCOPE_GLOBAL : KnowledgeBase.SCOPE_PERSONAL;
        }
        if (!KnowledgeBase.SCOPE_GLOBAL.equals(scope)
                && !KnowledgeBase.SCOPE_PERSONAL.equals(scope)
                && !KnowledgeBase.SCOPE_GROUP.equals(scope)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "scope 只能是 GLOBAL/PERSONAL/GROUP");
        }
        if (KnowledgeBase.SCOPE_GLOBAL.equals(scope) && !admin) {
            throw new BizException(ErrorCode.FORBIDDEN, "只有管理员可以创建全局知识库");
        }
        return scope;
    }

    private String normalizeGlobalVisibility(String value) {
        String visibility = value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
        if (visibility.isEmpty()) {
            return KnowledgeBase.VISIBILITY_PUBLIC;
        }
        if (!KnowledgeBase.VISIBILITY_PUBLIC.equals(visibility)
                && !KnowledgeBase.VISIBILITY_PRIVATE.equals(visibility)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "visibility 只能是 PUBLIC 或 PRIVATE");
        }
        return visibility;
    }

    private String normalizePermission(String value) {
        String permission = value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
        if (!KbAcl.PERMISSION_READ.equals(permission)
                && !KbAcl.PERMISSION_WRITE.equals(permission)
                && !KbAcl.PERMISSION_MANAGE.equals(permission)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "permission 只能是 READ/WRITE/MANAGE");
        }
        return permission;
    }

    private String sanitizeFileName(String original) {
        String name = original == null ? "" : original.replace('\\', '/');
        int slash = name.lastIndexOf('/');
        if (slash >= 0) {
            name = name.substring(slash + 1);
        }
        name = name.replaceAll("[\\r\\n\\t]", "").trim();
        if (name.isBlank()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "文件名不合法");
        }
        return name.length() > 255 ? name.substring(0, 255) : name;
    }

    private String sourceType(String fileName) {
        String lower = fileName.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".pdf")) return "PDF";
        if (lower.endsWith(".docx")) return "DOCX";
        if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "MD";
        if (lower.endsWith(".txt")) return "TXT";
        throw new BizException(ErrorCode.BAD_REQUEST, "仅支持 PDF / DOCX / MD / TXT 文档");
    }

    private String extensionOf(String sourceType) {
        return switch (sourceType) {
            case "PDF" -> "pdf";
            case "DOCX" -> "docx";
            case "MD" -> "md";
            default -> "txt";
        };
    }

    private String mimeOf(String sourceType) {
        return switch (sourceType) {
            case "PDF" -> "application/pdf";
            case "DOCX" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
            case "MD" -> "text/markdown; charset=utf-8";
            default -> "text/plain; charset=utf-8";
        };
    }

    private void validateMagic(String sourceType, byte[] data) {
        if ("PDF".equals(sourceType) && (data.length < 4 || data[0] != '%' || data[1] != 'P'
                || data[2] != 'D' || data[3] != 'F')) {
            throw new BizException(ErrorCode.BAD_REQUEST, "PDF 文件格式不合法");
        }
        if ("DOCX".equals(sourceType) && (data.length < 2 || data[0] != 'P' || data[1] != 'K')) {
            throw new BizException(ErrorCode.BAD_REQUEST, "DOCX 文件格式不合法");
        }
    }

    private String sha256(byte[] data) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
        } catch (Exception ex) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "计算文件摘要失败");
        }
    }

    private String stripExtension(String fileName) {
        int dot = fileName.lastIndexOf('.');
        String title = dot > 0 ? fileName.substring(0, dot) : fileName;
        return title.isBlank() ? fileName : title;
    }

    private KbResponse toResponse(KnowledgeBase kb, PermissionContext context,
                                  Map<Long, String> groupNames) {
        Long count = documentMapper.selectCount(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kb.getId())
                .ne(KbDocument::getStatus, KbDocument.STATUS_DELETED));
        String scope = kb.getScope() == null ? KnowledgeBase.SCOPE_GLOBAL : kb.getScope();
        return new KbResponse(
                kb.getId(), kb.getName(), kb.getDescription(), kb.getVisibility(), scope,
                kb.getOwnerId(), kb.getGroupId(),
                kb.getGroupId() == null ? null : groupNames.get(kb.getGroupId()),
                canWrite(kb, context), canManage(kb, context),
                kb.getStatus(), count == null ? 0 : count,
                kb.getCreatedAt() == null ? null : kb.getCreatedAt().toString());
    }

    private KbDocumentResponse toDocumentResponse(KbDocument document) {
        return toDocumentResponse(document, null);
    }

    private KbDocumentResponse toDocumentResponse(KbDocument document,
                                                  Map<Long, KbFolder> folders) {
        String folderPath = "";
        if (document.getFolderId() != null) {
            folderPath = folders == null
                    ? folderPaths.path(document.getKbId(), document.getFolderId())
                    : folderPaths.path(folders.get(document.getFolderId()), folders);
        }
        return new KbDocumentResponse(
                document.getId(), document.getKbId(), document.getTitle(), document.getFileName(),
                document.getSourceType(), document.getSizeBytes() == null ? 0 : document.getSizeBytes(),
                document.getStatus(), document.getErrorMessage(),
                document.getChunkCount() == null ? 0 : document.getChunkCount(),
                currentVersion(document),
                document.getCreatedAt() == null ? null : document.getCreatedAt().toString(),
                document.getFolderId(), folderPath);
    }

    private Long normalizeFolderId(Long kbId, Long folderId) {
        if (folderId == null || folderId <= 0) {
            return null;
        }
        KbFolder folder = folderMapper.selectById(folderId);
        if (folder == null || !folder.getKbId().equals(kbId)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "文件夹不存在");
        }
        return folderId;
    }

    private record UploadedFile(String fileName, String sourceType, byte[] data,
                                String hash, String mimeType) {
    }

    private record PermissionContext(boolean admin, Long userId,
                                     Map<Long, String> groupRoles,
                                     Map<Long, String> aclPermissions) {
    }
}
