package com.hellochat.redpacket.api;

import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import com.hellochat.redpacket.api.dto.ClaimResponse;
import com.hellochat.redpacket.api.dto.CreateRedPacketRequest;
import com.hellochat.redpacket.api.dto.RedPacketClaimStatusRequest;
import com.hellochat.redpacket.api.dto.RedPacketClaimStatusResponse;
import com.hellochat.redpacket.api.dto.RedPacketDetailResponse;
import com.hellochat.redpacket.api.dto.RedPacketResponse;
import com.hellochat.redpacket.application.RedPacketService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/redpackets")
public class RedPacketController {

    private final RedPacketService redPacketService;

    public RedPacketController(RedPacketService redPacketService) {
        this.redPacketService = redPacketService;
    }

    @PostMapping
    public ApiResponse<RedPacketResponse> create(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody CreateRedPacketRequest request) {
        return ApiResponse.ok(redPacketService.create(requireId(principal), request));
    }

    @PostMapping("/{id}/claim")
    public ApiResponse<ClaimResponse> claim(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long packetId) {
        return ApiResponse.ok(redPacketService.claim(requireId(principal), packetId));
    }

    @PostMapping("/claim-status")
    public ApiResponse<List<RedPacketClaimStatusResponse>> claimStatus(
            @AuthenticationPrincipal UserPrincipal principal,
            @Valid @RequestBody RedPacketClaimStatusRequest request) {
        return ApiResponse.ok(redPacketService.claimStatuses(
                requireId(principal), request.packetIds()));
    }

    @GetMapping("/{id}")
    public ApiResponse<RedPacketDetailResponse> detail(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable("id") Long packetId) {
        return ApiResponse.ok(redPacketService.detail(requireId(principal), packetId));
    }

    private Long requireId(UserPrincipal principal) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return principal.id();
    }
}
