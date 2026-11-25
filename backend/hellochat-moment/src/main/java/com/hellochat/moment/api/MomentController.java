package com.hellochat.moment.api;

import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import com.hellochat.moment.api.dto.CreateMomentCommentRequest;
import com.hellochat.moment.api.dto.CreateMomentRequest;
import com.hellochat.moment.api.dto.FeedResponse;
import com.hellochat.moment.api.dto.HandleMomentReportRequest;
import com.hellochat.moment.api.dto.LikeResponse;
import com.hellochat.moment.api.dto.MomentCommentResponse;
import com.hellochat.moment.api.dto.MomentReportResponse;
import com.hellochat.moment.api.dto.MomentResponse;
import com.hellochat.moment.api.dto.ReportMomentRequest;
import com.hellochat.moment.application.MomentService;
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
@RequestMapping("/api/v1/moments")
public class MomentController {

    private final MomentService momentService;

    public MomentController(MomentService momentService) {
        this.momentService = momentService;
    }

    @PostMapping
    public ApiResponse<MomentResponse> create(@AuthenticationPrincipal UserPrincipal principal,
                                              @Valid @RequestBody CreateMomentRequest request) {
        return ApiResponse.ok(momentService.create(requireId(principal), request));
    }

    @GetMapping("/feed")
    public ApiResponse<FeedResponse> feed(@AuthenticationPrincipal UserPrincipal principal,
                                          @RequestParam(value = "beforeId", required = false) Long beforeId,
                                          @RequestParam(value = "limit", defaultValue = "20") int limit) {
        return ApiResponse.ok(momentService.feed(requireId(principal), beforeId, limit));
    }

    @GetMapping("/search")
    public ApiResponse<FeedResponse> search(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam("q") String keyword,
            @RequestParam(value = "beforeId", required = false) Long beforeId,
            @RequestParam(value = "limit", defaultValue = "20") int limit) {
        return ApiResponse.ok(momentService.search(requireId(principal), keyword, beforeId, limit));
    }

    @GetMapping("/reports")
    public ApiResponse<List<MomentReportResponse>> reports(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(value = "status", defaultValue = "0") int status,
            @RequestParam(value = "limit", defaultValue = "50") int limit) {
        return ApiResponse.ok(momentService.listReports(requireId(principal), status, limit));
    }

    @PostMapping("/reports/{id}/handle")
    public ApiResponse<Void> handleReport(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long reportId,
            @Valid @RequestBody HandleMomentReportRequest request) {
        momentService.handleReport(requireId(principal), reportId, request.action());
        return ApiResponse.ok();
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@AuthenticationPrincipal UserPrincipal principal,
                                    @PathVariable("id") Long momentId) {
        momentService.delete(requireId(principal), momentId);
        return ApiResponse.ok();
    }

    @PostMapping("/{id}/like")
    public ApiResponse<LikeResponse> like(@AuthenticationPrincipal UserPrincipal principal,
                                          @PathVariable("id") Long momentId) {
        return ApiResponse.ok(momentService.toggleLike(requireId(principal), momentId));
    }

    @PostMapping("/{id}/comments")
    public ApiResponse<MomentCommentResponse> comment(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long momentId,
            @Valid @RequestBody CreateMomentCommentRequest request) {
        return ApiResponse.ok(momentService.comment(requireId(principal), momentId, request));
    }

    @DeleteMapping("/{id}/comments/{commentId}")
    public ApiResponse<Void> deleteComment(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long momentId,
            @PathVariable("commentId") Long commentId) {
        momentService.deleteComment(requireId(principal), momentId, commentId);
        return ApiResponse.ok();
    }

    @PostMapping("/{id}/report")
    public ApiResponse<Void> report(@AuthenticationPrincipal UserPrincipal principal,
                                    @PathVariable("id") Long momentId,
                                    @Valid @RequestBody ReportMomentRequest request) {
        momentService.report(requireId(principal), momentId, request);
        return ApiResponse.ok();
    }

    private Long requireId(UserPrincipal principal) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return principal.id();
    }
}
