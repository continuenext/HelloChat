package com.hellochat.wallet.api.dto;

import java.util.List;

public record WalletLedgerPageResponse(
        List<WalletLedgerEntryResponse> entries,
        Long nextBeforeId
) {
}
