package com.hellochat.message.api;

import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import com.hellochat.message.api.dto.ConversationResponse;
import com.hellochat.message.api.dto.CreateSingleConversationRequest;
import com.hellochat.message.api.dto.DeleteMessagesRequest;
import com.hellochat.message.api.dto.FavoriteResponse;
import com.hellochat.message.api.dto.ForwardMessageRequest;
import com.hellochat.message.api.dto.HistoryResponse;
import com.hellochat.message.api.dto.MarkReadRequest;
import com.hellochat.message.api.dto.MessageResponse;
import com.hellochat.message.api.dto.SendMessageRequest;
import com.hellochat.message.api.dto.SyncResponse;
import com.hellochat.message.application.ConversationService;
import com.hellochat.message.application.MessageService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/conversations")
public class ConversationController {

    private final ConversationService conversationService;
    private final MessageService messageService;

    public ConversationController(ConversationService conversationService,
                                  MessageService messageService) {
        this.conversationService = conversationService;
        this.messageService = messageService;
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> deleteConversation(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long conversationId) {
        conversationService.hideConversation(requireId(principal), conversationId);
        return ApiResponse.ok();
    }

    @PostMapping("/single")
    public ApiResponse<ConversationResponse> createSingle(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody CreateSingleConversationRequest request) {
        return ApiResponse.ok(
                conversationService.createSingle(requireId(principal), request.peerUserId()));
    }

    @GetMapping
    public ApiResponse<List<ConversationResponse>> list(
            @AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(conversationService.listConversations(requireId(principal)));
    }

    @GetMapping("/{id}/messages")
    public ApiResponse<HistoryResponse> history(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long conversationId,
            @RequestParam(value = "beforeSeq", required = false) Long beforeSeq,
            @RequestParam(value = "limit", defaultValue = "20") int limit) {
        return ApiResponse.ok(messageService.history(
                requireId(principal), conversationId, beforeSeq, limit));
    }

    @GetMapping("/{id}/sync")
    public ApiResponse<SyncResponse> sync(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long conversationId,
            @RequestParam(value = "afterSeq", defaultValue = "0") long afterSeq,
            @RequestParam(value = "limit", defaultValue = "100") int limit) {
        return ApiResponse.ok(messageService.sync(
                requireId(principal), conversationId, afterSeq, limit));
    }

    @PostMapping("/{id}/messages")
    public ApiResponse<MessageResponse> send(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long conversationId,
            @Valid @RequestBody SendMessageRequest request) {
        return ApiResponse.ok(messageService.send(
                requireId(principal), conversationId, request));
    }

    @PostMapping("/{id}/messages/delete")
    public ApiResponse<List<Long>> deleteMessages(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long conversationId,
            @Valid @RequestBody DeleteMessagesRequest request) {
        return ApiResponse.ok(messageService.deleteMessages(
                requireId(principal), conversationId, request.messageIds()));
    }

    @PostMapping("/{id}/messages/{messageId}/favorite")
    public ApiResponse<FavoriteResponse> favoriteMessage(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long conversationId,
            @PathVariable("messageId") Long messageId) {
        return ApiResponse.ok(messageService.favorite(
                requireId(principal), conversationId, messageId));
    }

    @PostMapping("/{id}/messages/{messageId}/recall")
    public ApiResponse<MessageResponse> recall(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long conversationId,
            @PathVariable("messageId") Long messageId) {
        return ApiResponse.ok(messageService.recall(
                requireId(principal), conversationId, messageId));
    }

    @PostMapping("/{id}/messages/{messageId}/forward")
    public ApiResponse<List<MessageResponse>> forward(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long conversationId,
            @PathVariable("messageId") Long messageId,
            @Valid @RequestBody ForwardMessageRequest request) {
        return ApiResponse.ok(messageService.forward(
                requireId(principal), conversationId, messageId, request));
    }

    @PostMapping("/{id}/read")
    public ApiResponse<Void> read(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long conversationId,
            @Valid @RequestBody MarkReadRequest request) {
        messageService.markRead(requireId(principal), conversationId, request.seq());
        return ApiResponse.ok();
    }

    private Long requireId(UserPrincipal principal) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return principal.id();
    }
}
