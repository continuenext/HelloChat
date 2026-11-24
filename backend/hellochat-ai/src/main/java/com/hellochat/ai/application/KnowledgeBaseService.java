package com.hellochat.ai.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import com.hellochat.ai.api.dto.AiCitation;
import com.hellochat.ai.api.dto.KbChunkResponse;
import com.hellochat.ai.api.dto.KbCreateRequest;
import com.hellochat.ai.api.dto.KbDocumentResponse;
import com.hellochat.ai.api.dto.KbResponse;
import com.hellochat.ai.api.dto.KbUpdateRequest;
import com.hellochat.ai.domain.KbChunk;
import com.hellochat.ai.domain.KbDocument;
import com.hellochat.ai.domain.KbIngestJob;
import com.hellochat.ai.domain.KnowledgeBase;
import com.hellochat.ai.infrastructure.AiDocumentStorage;
import com.hellochat.ai.infrastructure.mapper.KbChunkMapper;
import com.hellochat.ai.infrastructure.mapper.KbDocumentMapper;
import com.hellochat.ai.infrastructure.mapper.KbIngestJobMapper;
import com.hellochat.ai.infrastructure.mapper.KnowledgeBaseMapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.user.application.UserService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Service
public class KnowledgeBaseService {

    private static final long MAX_DOCUMENT_BYTES = 20L * 1024 * 1024;

    private final KnowledgeBaseMapper kbMapper;
    private final KbDocumentMapper documentMapper;
    private final KbChunkMapper chunkMapper;
    private final KbIngestJobMapper jobMapper;
    private final AiDocumentStorage storage;
    private final RagService ragService;
    private final UserService userService;
    private final RateLimitService rateLimitService;

    public KnowledgeBaseService(KnowledgeBaseMapper kbMapper,
                                KbDocumentMapper documentMapper,
                                KbChunkMapper chunkMapper,
                                KbIngestJobMapper jobMapper,
                                AiDocumentStorage storage,
                                RagService ragService,
                                UserService userService,
                                RateLimitService rateLimitService) {
        this.kbMapper = kbMapper;
        this.documentMapper = documentMapper;
        this.chunkMapper = chunkMapper;
        this.jobMapper = jobMapper;
        this.storage = storage;
        this.ragService = ragService;
        this.userService = userService;
        this.rateLimitService = rateLimitService;
    }

    public boolean isAdmin(Long userId) {
        return userService.isAdmin(userId);
    }

    public List<KbResponse> list(Long userId) {
        List<KnowledgeBase> bases;
        if (isAdmin(userId)) {
            bases = kbMapper.selectList(new LambdaQueryWrapper<KnowledgeBase>()
                    .eq(KnowledgeBase::getStatus, KnowledgeBase.STATUS_ACTIVE)
                    .orderByDesc(KnowledgeBase::getUpdatedAt));
        } else {
            bases = kbMapper.selectList(new LambdaQueryWrapper<KnowledgeBase>()
                    .eq(KnowledgeBase::getStatus, KnowledgeBase.STATUS_ACTIVE)
                    .and(wrapper -> wrapper
                            .eq(KnowledgeBase::getVisibility, KnowledgeBase.VISIBILITY_PUBLIC)
                            .or()
                            .eq(KnowledgeBase::getOwnerId, userId))
                    .orderByDesc(KnowledgeBase::getUpdatedAt));
        }
        return bases.stream().map(this::toResponse).toList();
    }

    @Transactional
    public KbResponse create(Long userId, KbCreateRequest request) {
        requireAdmin(userId);
        String name = request.name().trim();
        if (name.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "知识库名称不能为空");
        }
        rateLimitService.check("rl:kb_create:" + userId, 20, Duration.ofHours(1));
        KnowledgeBase kb = new KnowledgeBase();
        kb.setName(name);
        kb.setDescription(request.description() == null ? null : request.description().trim());
        kb.setOwnerId(userId);
        kb.setVisibility(normalizeVisibility(request.visibility()));
        kb.setStatus(KnowledgeBase.STATUS_ACTIVE);
        kb.setCreatedAt(LocalDateTime.now());
        kb.setUpdatedAt(LocalDateTime.now());
        try {
            kbMapper.insert(kb);
        } catch (DuplicateKeyException ex) {
            throw new BizException(ErrorCode.CONFLICT, "你已经创建过同名知识库");
        }
        return toResponse(kb);
    }

    @Transactional
    public KbResponse update(Long userId, Long kbId, KbUpdateRequest request) {
        requireAdmin(userId);
        KnowledgeBase kb = requireManagedKb(kbId);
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
            kb.setVisibility(normalizeVisibility(request.visibility()));
        }
        kb.setUpdatedAt(LocalDateTime.now());
        try {
            kbMapper.updateById(kb);
        } catch (DuplicateKeyException ex) {
            throw new BizException(ErrorCode.CONFLICT, "你已经创建过同名知识库");
        }
        return toResponse(kb);
    }

    @Transactional
    public void delete(Long userId, Long kbId) {
        requireAdmin(userId);
        KnowledgeBase kb = requireManagedKb(kbId);
        ragService.deleteKnowledgeBase(kbId);
        List<KbDocument> documents = documentMapper.selectList(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .ne(KbDocument::getStatus, KbDocument.STATUS_DELETED));
        for (KbDocument document : documents) {
            document.setStatus(KbDocument.STATUS_DELETED);
            document.setUpdatedAt(LocalDateTime.now());
            documentMapper.updateById(document);
            storage.delete(document.getObjectKey());
        }
        chunkMapper.delete(new LambdaQueryWrapper<KbChunk>().eq(KbChunk::getKbId, kbId));
        kb.setStatus(KnowledgeBase.STATUS_DELETED);
        kb.setUpdatedAt(LocalDateTime.now());
        kbMapper.updateById(kb);
    }

    public List<KbDocumentResponse> listDocuments(Long userId, Long kbId) {
        requireReadableKb(kbId, userId);
        return documentMapper.selectList(new LambdaQueryWrapper<KbDocument>()
                        .eq(KbDocument::getKbId, kbId)
                        .ne(KbDocument::getStatus, KbDocument.STATUS_DELETED)
                        .orderByDesc(KbDocument::getCreatedAt))
                .stream().map(this::toDocumentResponse).toList();
    }

    @Transactional
    public KbDocumentResponse uploadDocument(Long userId, Long kbId, MultipartFile file, String title) {
        requireAdmin(userId);
        KnowledgeBase kb = requireManagedKb(kbId);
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
        String hash = sha256(data);
        Long duplicate = documentMapper.selectCount(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kbId)
                .eq(KbDocument::getContentHash, hash)
                .ne(KbDocument::getStatus, KbDocument.STATUS_DELETED));
        if (duplicate != null && duplicate > 0) {
            throw new BizException(ErrorCode.CONFLICT, "相同内容的文档已存在");
        }

        Long documentId = IdWorker.getId();
        String objectKey = "ai-docs/" + kb.getId() + "/" + documentId + "/"
                + UUID.randomUUID().toString().replace("-", "") + "." + extensionOf(sourceType);
        storage.put(objectKey, data, mimeOf(sourceType));
        KbDocument document = new KbDocument();
        document.setId(documentId);
        document.setKbId(kbId);
        document.setTitle(title == null || title.isBlank()
                ? stripExtension(fileName) : title.trim());
        if (document.getTitle().length() > 200) {
            document.setTitle(document.getTitle().substring(0, 200));
        }
        document.setFileName(fileName);
        document.setSourceType(sourceType);
        document.setObjectKey(objectKey);
        document.setMimeType(mimeOf(sourceType));
        document.setSizeBytes((long) data.length);
        document.setContentHash(hash);
        document.setVersion(1);
        document.setStatus(KbDocument.STATUS_PENDING);
        document.setChunkCount(0);
        document.setCreatedBy(userId);
        document.setCreatedAt(LocalDateTime.now());
        document.setUpdatedAt(LocalDateTime.now());
        try {
            documentMapper.insert(document);
            enqueue(document.getId(), KbIngestJob.TYPE_INGEST);
        } catch (Exception ex) {
            storage.delete(objectKey);
            throw ex;
        }
        return toDocumentResponse(document);
    }

    @Transactional
    public void deleteDocument(Long userId, Long kbId, Long documentId) {
        requireAdmin(userId);
        requireManagedKb(kbId);
        KbDocument document = requireDocument(kbId, documentId);
        document.setStatus(KbDocument.STATUS_DELETED);
        document.setUpdatedAt(LocalDateTime.now());
        documentMapper.updateById(document);
        ragService.deleteDocument(documentId);
        chunkMapper.delete(new LambdaQueryWrapper<KbChunk>()
                .eq(KbChunk::getDocumentId, documentId));
        storage.delete(document.getObjectKey());
    }

    @Transactional
    public KbDocumentResponse reindexDocument(Long userId, Long kbId, Long documentId) {
        requireAdmin(userId);
        requireManagedKb(kbId);
        KbDocument document = requireDocument(kbId, documentId);
        Long activeJobs = jobMapper.selectCount(new LambdaQueryWrapper<KbIngestJob>()
                .eq(KbIngestJob::getDocumentId, documentId)
                .in(KbIngestJob::getStatus, KbIngestJob.STATUS_PENDING, KbIngestJob.STATUS_RUNNING));
        if (activeJobs != null && activeJobs > 0) {
            throw new BizException(ErrorCode.CONFLICT, "文档正在处理中");
        }
        document.setStatus(KbDocument.STATUS_PENDING);
        document.setVersion((document.getVersion() == null ? 1 : document.getVersion()) + 1);
        document.setErrorMessage(null);
        document.setChunkCount(0);
        document.setUpdatedAt(LocalDateTime.now());
        documentMapper.updateById(document);
        // 重建期间不再返回旧版本内容；失败时保留 FAILED 状态供管理员重试
        ragService.deleteDocument(documentId);
        chunkMapper.delete(new LambdaQueryWrapper<KbChunk>()
                .eq(KbChunk::getDocumentId, documentId));
        enqueue(documentId, KbIngestJob.TYPE_REINDEX);
        return toDocumentResponse(document);
    }

    public List<KbChunkResponse> listChunks(Long userId, Long kbId, Long documentId) {
        requireAdmin(userId);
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
        requireReadableKb(kbId, userId);
        return ragService.searchInKbs(query, List.of(kbId), maxResults);
    }

    public List<Long> accessibleKbIds(Long userId) {
        List<KnowledgeBase> bases;
        if (isAdmin(userId)) {
            bases = kbMapper.selectList(new LambdaQueryWrapper<KnowledgeBase>()
                    .eq(KnowledgeBase::getStatus, KnowledgeBase.STATUS_ACTIVE));
        } else {
            bases = kbMapper.selectList(new LambdaQueryWrapper<KnowledgeBase>()
                    .eq(KnowledgeBase::getStatus, KnowledgeBase.STATUS_ACTIVE)
                    .and(wrapper -> wrapper
                            .eq(KnowledgeBase::getVisibility, KnowledgeBase.VISIBILITY_PUBLIC)
                            .or()
                            .eq(KnowledgeBase::getOwnerId, userId)));
        }
        return bases.stream().map(KnowledgeBase::getId).toList();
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

    private KnowledgeBase requireManagedKb(Long kbId) {
        KnowledgeBase kb = kbMapper.selectById(kbId);
        if (kb == null || !KnowledgeBase.STATUS_ACTIVE.equals(kb.getStatus())) {
            throw new BizException(ErrorCode.NOT_FOUND, "知识库不存在");
        }
        return kb;
    }

    private KnowledgeBase requireReadableKb(Long kbId, Long userId) {
        KnowledgeBase kb = requireManagedKb(kbId);
        if (isAdmin(userId)
                || KnowledgeBase.VISIBILITY_PUBLIC.equals(kb.getVisibility())
                || userId.equals(kb.getOwnerId())) {
            return kb;
        }
        throw new BizException(ErrorCode.FORBIDDEN, "无权访问该知识库");
    }

    private KbDocument requireDocument(Long kbId, Long documentId) {
        KbDocument document = documentMapper.selectById(documentId);
        if (document == null || !document.getKbId().equals(kbId)
                || KbDocument.STATUS_DELETED.equals(document.getStatus())) {
            throw new BizException(ErrorCode.NOT_FOUND, "文档不存在");
        }
        return document;
    }

    private void requireAdmin(Long userId) {
        if (!isAdmin(userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "需要管理员权限");
        }
    }

    private String normalizeVisibility(String value) {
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

    private KbResponse toResponse(KnowledgeBase kb) {
        Long count = documentMapper.selectCount(new LambdaQueryWrapper<KbDocument>()
                .eq(KbDocument::getKbId, kb.getId())
                .ne(KbDocument::getStatus, KbDocument.STATUS_DELETED));
        return new KbResponse(
                kb.getId(), kb.getName(), kb.getDescription(), kb.getVisibility(),
                kb.getOwnerId(), kb.getStatus(), count == null ? 0 : count,
                kb.getCreatedAt() == null ? null : kb.getCreatedAt().toString());
    }

    private KbDocumentResponse toDocumentResponse(KbDocument document) {
        return new KbDocumentResponse(
                document.getId(), document.getKbId(), document.getTitle(), document.getFileName(),
                document.getSourceType(), document.getSizeBytes() == null ? 0 : document.getSizeBytes(),
                document.getStatus(), document.getErrorMessage(),
                document.getChunkCount() == null ? 0 : document.getChunkCount(),
                document.getVersion() == null ? 1 : document.getVersion(),
                document.getCreatedAt() == null ? null : document.getCreatedAt().toString());
    }
}
