package com.hellochat.ai.api;

import com.hellochat.ai.api.dto.AiChatRequest;
import com.hellochat.ai.api.dto.AiChatResponse;
import com.hellochat.ai.api.dto.AiConversationMessageResponse;
import com.hellochat.ai.api.dto.AiConversationResponse;
import com.hellochat.ai.api.dto.AiFeedbackRequest;
import com.hellochat.ai.api.dto.AiHistoryResponse;
import com.hellochat.ai.api.dto.AiKnowledgeRequest;
import com.hellochat.ai.api.dto.AiQuotaResponse;
import com.hellochat.ai.api.dto.CreateAiConversationRequest;
import com.hellochat.ai.api.dto.UpdateAiConversationRequest;
import com.hellochat.ai.api.dto.AiSearchResponse;
import com.hellochat.ai.api.dto.AiStatusResponse;
import com.hellochat.ai.api.dto.AiUsageResponse;
import com.hellochat.ai.api.dto.CreateKbFolderRequest;
import com.hellochat.ai.api.dto.KbAclRequest;
import com.hellochat.ai.api.dto.KbAclResponse;
import com.hellochat.ai.api.dto.KbChunkResponse;
import com.hellochat.ai.api.dto.KbCreateRequest;
import com.hellochat.ai.api.dto.KbDocumentResponse;
import com.hellochat.ai.api.dto.KbDocumentVersionResponse;
import com.hellochat.ai.api.dto.KbFolderResponse;
import com.hellochat.ai.api.dto.KbResponse;
import com.hellochat.ai.api.dto.KbScopeRequest;
import com.hellochat.ai.api.dto.KbScopeResponse;
import com.hellochat.ai.api.dto.KbSearchRequest;
import com.hellochat.ai.api.dto.KbTreeResponse;
import com.hellochat.ai.api.dto.KbUpdateRequest;
import com.hellochat.ai.api.dto.MoveKbDocumentRequest;
import com.hellochat.ai.api.dto.UpdateKbFolderRequest;
import com.hellochat.ai.application.AiChatService;
import com.hellochat.ai.application.AiConversationService;
import com.hellochat.ai.application.AiUsageService;
import com.hellochat.ai.application.KbFolderService;
import com.hellochat.ai.application.KbScopeService;
import com.hellochat.ai.application.KnowledgeBaseService;
import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import reactor.core.Disposable;

import java.io.IOException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

@RestController
@RequestMapping("/api/v1/ai")
public class AiController {

    private static final ScheduledExecutorService HEARTBEAT = Executors.newSingleThreadScheduledExecutor(task -> {
        Thread thread = new Thread(task, "ai-sse-heartbeat");
        thread.setDaemon(true);
        return thread;
    });

    private final AiChatService aiChatService;
    private final AiConversationService aiConversationService;
    private final KnowledgeBaseService knowledgeBaseService;
    private final KbFolderService kbFolderService;
    private final KbScopeService kbScopeService;
    private final AiUsageService aiUsageService;

    public AiController(AiChatService aiChatService,
                        AiConversationService aiConversationService,
                        KnowledgeBaseService knowledgeBaseService,
                        KbFolderService kbFolderService,
                        KbScopeService kbScopeService,
                        AiUsageService aiUsageService) {
        this.aiChatService = aiChatService;
        this.aiConversationService = aiConversationService;
        this.knowledgeBaseService = knowledgeBaseService;
        this.kbFolderService = kbFolderService;
        this.kbScopeService = kbScopeService;
        this.aiUsageService = aiUsageService;
    }

    @PostMapping("/chat")
    public ApiResponse<AiChatResponse> chat(@AuthenticationPrincipal UserPrincipal principal,
                                            @Valid @RequestBody AiChatRequest request) {
        return ApiResponse.ok(aiChatService.chat(requireId(principal), request));
    }

    /**
     * SSE 事件顺序：meta（引用来源）→ delta（增量文本）→ done；异常时发送 error。
     */
    @PostMapping(value = "/chat/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter chatStream(@AuthenticationPrincipal UserPrincipal principal,
                                 @Valid @RequestBody AiChatRequest request,
                                 HttpServletResponse response) {
        AiChatService.AiStream stream = aiChatService.stream(requireId(principal), request);
        response.setHeader("Cache-Control", "no-cache");
        response.setHeader("X-Accel-Buffering", "no");
        SseEmitter emitter = new SseEmitter(180_000L);
        AtomicBoolean closed = new AtomicBoolean(false);

        try {
            emitter.send(SseEmitter.event().name("meta").data(Map.of(
                    "sessionId", stream.sessionId(),
                    "citations", stream.citations())));
        } catch (IOException ex) {
            emitter.completeWithError(ex);
            return emitter;
        }

        Disposable subscription = stream.tokens().subscribe(
                token -> send(emitter, closed, "delta", Map.of("content", token)),
                error -> {
                    send(emitter, closed, "error", Map.of(
                            "message", error.getMessage() == null ? "AI 生成失败" : error.getMessage()));
                    if (closed.compareAndSet(false, true)) {
                        emitter.complete();
                    }
                },
                () -> {
                    Map<String, Object> data = new HashMap<>();
                    data.put("sessionId", stream.sessionId());
                    long messageId = stream.messageId() == null ? 0 : stream.messageId().getAsLong();
                    if (messageId > 0) {
                        data.put("messageId", messageId);
                    }
                    send(emitter, closed, "done", data);
                    if (closed.compareAndSet(false, true)) {
                        emitter.complete();
                    }
                });
        // 长时间没有 token 时发心跳，避免 Nginx/浏览器判定连接空闲。
        ScheduledFuture<?> heartbeat = HEARTBEAT.scheduleAtFixedRate(() -> send(emitter, closed, "ping",
                        Map.of("ts", System.currentTimeMillis())),
                15, 15, TimeUnit.SECONDS);
        Runnable stopHeartbeat = () -> heartbeat.cancel(false);
        emitter.onCompletion(() -> {
            stopHeartbeat.run();
            subscription.dispose();
        });
        emitter.onTimeout(() -> {
            stopHeartbeat.run();
            subscription.dispose();
            if (closed.compareAndSet(false, true)) {
                emitter.complete();
            }
        });
        emitter.onError(error -> {
            stopHeartbeat.run();
            subscription.dispose();
        });
        return emitter;
    }

    @PostMapping("/chat/cancel")
    public ApiResponse<Map<String, Boolean>> cancelChat(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam("sessionId") String sessionId) {
        boolean cancelled = aiChatService.cancel(requireId(principal), sessionId);
        return ApiResponse.ok(Map.of("cancelled", cancelled));
    }

    private void send(SseEmitter emitter, AtomicBoolean closed, String event, Object data) {
        if (closed.get()) {
            return;
        }
        try {
            emitter.send(SseEmitter.event().name(event).data(data));
        } catch (IOException | IllegalStateException ex) {
            closed.set(true);
            emitter.completeWithError(ex);
        }
    }

    @GetMapping("/conversations")
    public ApiResponse<List<AiConversationResponse>> conversations(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(value = "limit", defaultValue = "50") int limit) {
        return ApiResponse.ok(aiConversationService.list(requireId(principal), limit));
    }

    @PostMapping("/conversations")
    public ApiResponse<AiConversationResponse> createConversation(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody(required = false) CreateAiConversationRequest request) {
        return ApiResponse.ok(aiConversationService.create(requireId(principal),
                request == null ? null : request.title()));
    }

    @PatchMapping("/conversations/{id}")
    public ApiResponse<AiConversationResponse> renameConversation(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") String conversationId,
            @Valid @RequestBody UpdateAiConversationRequest request) {
        return ApiResponse.ok(aiConversationService.rename(
                requireId(principal), conversationId, request.title()));
    }

    @DeleteMapping("/conversations/{id}")
    public ApiResponse<Void> deleteConversation(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") String conversationId) {
        aiConversationService.delete(requireId(principal), conversationId);
        return ApiResponse.ok();
    }

    /**
     * 重新生成最后一条回答（非流式）；会删除旧回答后重新调用模型。
     */
    @PostMapping("/conversations/{id}/regenerate")
    public ApiResponse<AiChatResponse> regenerate(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") String conversationId) {
        return ApiResponse.ok(aiChatService.regenerate(requireId(principal), conversationId));
    }

    @PostMapping("/conversations/{id}/messages/{messageId}/feedback")
    public ApiResponse<AiConversationMessageResponse> feedback(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") String conversationId,
            @PathVariable("messageId") Long messageId,
            @Valid @RequestBody AiFeedbackRequest request) {
        return ApiResponse.ok(aiConversationService.setFeedback(
                requireId(principal), conversationId, messageId, request.feedback()));
    }

    @GetMapping("/conversations/{id}/messages")
    public ApiResponse<List<AiConversationMessageResponse>> conversationMessages(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") String conversationId,
            @RequestParam(value = "limit", defaultValue = "50") int limit,
            @RequestParam(value = "beforeId", required = false) Long beforeId) {
        return ApiResponse.ok(aiConversationService.messages(
                requireId(principal), conversationId, limit, beforeId));
    }

    @DeleteMapping("/conversations/{id}/messages")
    public ApiResponse<Void> clearConversationMessages(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") String conversationId) {
        aiConversationService.clearMessages(requireId(principal), conversationId);
        return ApiResponse.ok();
    }

    @GetMapping("/history")
    public ApiResponse<AiHistoryResponse> history(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(value = "sessionId", required = false) String sessionId) {
        return ApiResponse.ok(aiChatService.history(requireId(principal), sessionId));
    }

    @DeleteMapping("/history")
    public ApiResponse<Void> clearHistory(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(value = "sessionId", required = false) String sessionId) {
        aiChatService.clearHistory(requireId(principal), sessionId);
        return ApiResponse.ok();
    }

    @GetMapping("/chat/scope")
    public ApiResponse<KbScopeResponse> chatScope(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam("sessionId") String sessionId) {
        Long userId = requireId(principal);
        aiConversationService.requireOwned(userId, sessionId);
        return ApiResponse.ok(kbScopeService.get(userId, sessionId));
    }

    @PutMapping("/chat/scope")
    public ApiResponse<KbScopeResponse> saveChatScope(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody KbScopeRequest request) {
        Long userId = requireId(principal);
        aiConversationService.requireOwned(userId, request.sessionId());
        return ApiResponse.ok(kbScopeService.save(userId, request));
    }

    @DeleteMapping("/chat/scope")
    public ApiResponse<Void> resetChatScope(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam("sessionId") String sessionId) {
        Long userId = requireId(principal);
        aiConversationService.requireOwned(userId, sessionId);
        kbScopeService.reset(userId, sessionId);
        return ApiResponse.ok();
    }

    @GetMapping("/status")
    public ApiResponse<AiStatusResponse> status() {
        return ApiResponse.ok(aiChatService.status());
    }

    @GetMapping("/search")
    public ApiResponse<AiSearchResponse> search(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam("q") String query) {
        return ApiResponse.ok(aiChatService.search(requireId(principal), query));
    }

    @PostMapping("/knowledge")
    public ApiResponse<Void> knowledge(@AuthenticationPrincipal UserPrincipal principal,
                                       @Valid @RequestBody AiKnowledgeRequest request) {
        aiChatService.addKnowledge(requireId(principal), request);
        return ApiResponse.ok();
    }

    @GetMapping("/kbs")
    public ApiResponse<List<KbResponse>> knowledgeBases(
            @AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(knowledgeBaseService.list(requireId(principal)));
    }

    @PostMapping("/kbs")
    public ApiResponse<KbResponse> createKnowledgeBase(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody KbCreateRequest request) {
        return ApiResponse.ok(knowledgeBaseService.create(requireId(principal), request));
    }

    @PatchMapping("/kbs/{id}")
    public ApiResponse<KbResponse> updateKnowledgeBase(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @Valid @RequestBody KbUpdateRequest request) {
        return ApiResponse.ok(knowledgeBaseService.update(requireId(principal), kbId, request));
    }

    @DeleteMapping("/kbs/{id}")
    public ApiResponse<Void> deleteKnowledgeBase(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId) {
        knowledgeBaseService.delete(requireId(principal), kbId);
        return ApiResponse.ok();
    }

    @GetMapping("/kbs/{id}/documents")
    public ApiResponse<List<KbDocumentResponse>> documents(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId) {
        return ApiResponse.ok(knowledgeBaseService.listDocuments(requireId(principal), kbId));
    }

    @PostMapping("/kbs/{id}/documents")
    public ApiResponse<KbDocumentResponse> uploadDocument(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "title", required = false) String title,
            @RequestParam(value = "folderId", required = false) Long folderId) {
        return ApiResponse.ok(knowledgeBaseService.uploadDocument(
                requireId(principal), kbId, file, title, folderId));
    }

    @GetMapping("/kb-tree")
    public ApiResponse<List<KbTreeResponse>> kbTree(
            @AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(kbFolderService.treeForUser(requireId(principal)));
    }

    @GetMapping("/my-knowledge")
    public ApiResponse<List<KbTreeResponse>> myKnowledge(
            @AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(kbFolderService.myTree(requireId(principal)));
    }

    @GetMapping("/kbs/{id}/folders")
    public ApiResponse<List<KbFolderResponse>> folders(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId) {
        return ApiResponse.ok(kbFolderService.tree(requireId(principal), kbId));
    }

    @PostMapping("/kbs/{id}/folders")
    public ApiResponse<KbFolderResponse> createFolder(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @Valid @RequestBody CreateKbFolderRequest request) {
        return ApiResponse.ok(kbFolderService.create(requireId(principal), kbId, request));
    }

    @PatchMapping("/kbs/{id}/folders/{folderId}")
    public ApiResponse<KbFolderResponse> renameFolder(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @PathVariable("folderId") Long folderId,
            @Valid @RequestBody UpdateKbFolderRequest request) {
        return ApiResponse.ok(kbFolderService.rename(
                requireId(principal), kbId, folderId, request.name()));
    }

    @DeleteMapping("/kbs/{id}/folders/{folderId}")
    public ApiResponse<Void> deleteFolder(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @PathVariable("folderId") Long folderId) {
        kbFolderService.delete(requireId(principal), kbId, folderId);
        return ApiResponse.ok();
    }

    @PatchMapping("/kbs/{id}/documents/{documentId}/folder")
    public ApiResponse<KbDocumentResponse> moveDocument(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @PathVariable("documentId") Long documentId,
            @RequestBody MoveKbDocumentRequest request) {
        return ApiResponse.ok(knowledgeBaseService.moveDocument(
                requireId(principal), kbId, documentId, request.folderId()));
    }

    @DeleteMapping("/kbs/{id}/documents/{documentId}")
    public ApiResponse<Void> deleteDocument(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @PathVariable("documentId") Long documentId) {
        knowledgeBaseService.deleteDocument(requireId(principal), kbId, documentId);
        return ApiResponse.ok();
    }

    @PostMapping("/kbs/{id}/documents/{documentId}/reindex")
    public ApiResponse<KbDocumentResponse> reindexDocument(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @PathVariable("documentId") Long documentId) {
        return ApiResponse.ok(knowledgeBaseService.reindexDocument(
                requireId(principal), kbId, documentId));
    }

    @PostMapping("/kbs/{id}/documents/{documentId}/versions")
    public ApiResponse<KbDocumentResponse> uploadVersion(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @PathVariable("documentId") Long documentId,
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "title", required = false) String title) {
        return ApiResponse.ok(knowledgeBaseService.uploadNewVersion(
                requireId(principal), kbId, documentId, file, title));
    }

    @GetMapping("/kbs/{id}/documents/{documentId}/versions")
    public ApiResponse<List<KbDocumentVersionResponse>> versions(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @PathVariable("documentId") Long documentId) {
        return ApiResponse.ok(knowledgeBaseService.listVersions(
                requireId(principal), kbId, documentId));
    }

    @PostMapping("/kbs/{id}/documents/{documentId}/versions/{version}/restore")
    public ApiResponse<KbDocumentResponse> restoreVersion(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @PathVariable("documentId") Long documentId,
            @PathVariable("version") int version) {
        return ApiResponse.ok(knowledgeBaseService.restoreVersion(
                requireId(principal), kbId, documentId, version));
    }

    @GetMapping("/kbs/{id}/acl")
    public ApiResponse<List<KbAclResponse>> acl(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId) {
        return ApiResponse.ok(knowledgeBaseService.listAcl(requireId(principal), kbId));
    }

    @PostMapping("/kbs/{id}/acl")
    public ApiResponse<KbAclResponse> grantAcl(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @Valid @RequestBody KbAclRequest request) {
        return ApiResponse.ok(knowledgeBaseService.grantAcl(requireId(principal), kbId, request));
    }

    @DeleteMapping("/kbs/{id}/acl/{userId}")
    public ApiResponse<Void> revokeAcl(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @PathVariable("userId") Long userId) {
        knowledgeBaseService.revokeAcl(requireId(principal), kbId, userId);
        return ApiResponse.ok();
    }

    @GetMapping("/quota")
    public ApiResponse<AiQuotaResponse> quota(
            @AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(aiUsageService.quota(requireId(principal)));
    }

    @GetMapping("/usage")
    public ApiResponse<AiUsageResponse> usage(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(value = "days", defaultValue = "30") int days) {
        Long userId = requireId(principal);
        if (!knowledgeBaseService.isAdmin(userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "需要管理员权限");
        }
        return ApiResponse.ok(aiUsageService.summary(days));
    }

    @GetMapping("/kbs/{id}/documents/{documentId}/chunks")
    public ApiResponse<List<KbChunkResponse>> chunks(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @PathVariable("documentId") Long documentId) {
        return ApiResponse.ok(knowledgeBaseService.listChunks(
                requireId(principal), kbId, documentId));
    }

    @PostMapping("/kbs/{id}/search-test")
    public ApiResponse<List<com.hellochat.ai.api.dto.AiCitation>> searchTest(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long kbId,
            @Valid @RequestBody KbSearchRequest request) {
        return ApiResponse.ok(knowledgeBaseService.searchInKb(
                requireId(principal), kbId, request.query(), 5));
    }

    private Long requireId(UserPrincipal principal) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return principal.id();
    }
}
