package com.hellochat.message.api.dto;

import java.util.List;

/**
 * 离线消息增量同步结果：客户端按 nextAfterSeq 继续拉取，直到 hasMore=false。
 */
public record SyncResponse(
        List<MessageResponse> messages,
        long lastSeq,
        boolean hasMore,
        Long nextAfterSeq
) {
}
