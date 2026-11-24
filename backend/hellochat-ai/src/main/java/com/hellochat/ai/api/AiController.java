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
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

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
