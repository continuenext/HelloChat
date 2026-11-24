package com.hellochat.wallet.api;

import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.security.UserPrincipal;
import com.hellochat.wallet.api.dto.RechargeRequest;
import com.hellochat.wallet.api.dto.WalletLedgerPageResponse;
import com.hellochat.wallet.api.dto.WalletResponse;
import com.hellochat.wallet.application.WalletService;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/wallet")
public class WalletController {

    private final WalletService walletService;

    public WalletController(WalletService walletService) {
        this.walletService = walletService;
    }

    @GetMapping
    public ApiResponse<WalletResponse> wallet(@AuthenticationPrincipal UserPrincipal principal) {
        return ApiResponse.ok(walletService.getOrCreate(requireId(principal)));
    }

    @GetMapping("/ledger")
    public ApiResponse<WalletLedgerPageResponse> ledger(
            @AuthenticationPrincipal UserPrincipal principal,
            @RequestParam(value = "beforeId", required = false) Long beforeId,
            @RequestParam(value = "limit", defaultValue = "20") int limit) {
        return ApiResponse.ok(walletService.ledger(requireId(principal), beforeId, limit));
    }

    /**
     * 仅用于开发演示：生产环境必须关闭 app.wallet.demo-recharge-enabled。
     */
    @PostMapping("/recharge")
    public ApiResponse<WalletResponse> recharge(@AuthenticationPrincipal UserPrincipal principal,
                                                @Valid @RequestBody RechargeRequest request) {
        return ApiResponse.ok(walletService.recharge(
                requireId(principal), request.amountCents(), request.clientRequestId()));
    }

    private Long requireId(UserPrincipal principal) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return principal.id();
    }
}
