package com.hellochat.ai.api.dto;

import java.util.List;

/**
 * folderIds 为空表示检索整个知识库；有值表示只检索这些目录及其子目录。
 */
public record KbScopeItemRequest(Long kbId, List<Long> folderIds) {
}
