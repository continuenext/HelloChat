package com.hellochat.ai.api;

import com.hellochat.ai.api.dto.AiChatRequest;
import com.hellochat.ai.api.dto.AiChatResponse;
import com.hellochat.ai.api.dto.AiHistoryResponse;
import com.hellochat.ai.api.dto.AiKnowledgeRequest;
import com.hellochat.ai.api.dto.AiSearchResponse;
import com.hellochat.ai.api.dto.AiStatusResponse;
import com.hellochat.ai.application.AiChatService;
import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import reactor.core.Disposable;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

@RestController
@RequestMapping("/api/v1/ai")
public class AiController {

    private final AiChatService aiChatService;

    public AiController(AiChatService aiChatService) {
        this.aiChatService = aiChatService;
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
                    send(emitter, closed, "done", Map.of("sessionId", stream.sessionId()));
                    if (closed.compareAndSet(false, true)) {
                        emitter.complete();
                    }
                });
        emitter.onCompletion(subscription::dispose);
        emitter.onTimeout(() -> {
            subscription.dispose();
            if (closed.compareAndSet(false, true)) {
                emitter.complete();
            }
        });
        emitter.onError(error -> subscription.dispose());
        return emitter;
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

    @GetMapping("/history")
    public ApiResponse<AiHistoryResponse> history(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(value = "sessionId", required = false) String sessionId) {
        return ApiResponse.ok(aiChatService.history(requireId(principal), sessionId));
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

    private Long requireId(UserPrincipal principal) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return principal.id();
    }
}
