package com.hellochat.wallet.api.dto;

public record WalletLedgerEntryResponse(
        Long id,
        String direction,
        long amountCents,
        long balanceAfterCents,
        String bizType,
        String bizId,
        String remark,
        String createdAt
) {
}
