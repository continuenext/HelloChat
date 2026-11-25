package com.hellochat.ai.api.dto;

import java.util.List;

public record KbTreeResponse(
        Long kbId,
        String kbName,
        String scope,
        List<KbFolderResponse> folders
) {
}
