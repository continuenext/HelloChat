package com.hellochat.ai.api.dto;

import java.util.List;

public record KbTreeResponse(
        Long kbId,
        String kbName,
        String scope,
        Long ownerId,
        boolean mine,
        List<KbFolderResponse> folders
) {
}
