package com.hellochat.ai.api.dto;

import java.util.List;

public record KbFolderResponse(
        Long id,
        Long kbId,
        Long parentId,
        String name,
        String path,
        int depth,
        long documentCount,
        List<KbFolderResponse> children
) {
}
