package com.hellochat.wallet.api.dto;

public record WalletResponse(
        Long userId,
        long balanceCents,
        String updatedAt
) {
}
