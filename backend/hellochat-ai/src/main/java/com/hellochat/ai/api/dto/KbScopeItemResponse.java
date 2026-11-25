package com.hellochat.ai.api.dto;

import java.util.List;

public record KbScopeItemResponse(
        Long kbId,
        String kbName,
        String scope,
        boolean wholeKb,
        List<KbFolderRef> folders
) {
}
