package com.hellochat.common.moderation;

import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * 轻量内容审核。生产环境应替换为专业内容安全服务（文本/图片审核）。
 */
@Service
public class ContentModerationService {

    private final boolean enabled;
    private final List<String> bannedWords;

    public ContentModerationService(
            @Value("${app.moderation.enabled:true}") boolean enabled,
            @Value("${app.moderation.banned-words:赌博,诈骗,毒品,色情,暴力,恐怖,代开发票}") String words) {
        this.enabled = enabled;
        this.bannedWords = Arrays.stream(words.split(","))
                .map(String::trim)
                .filter(word -> !word.isEmpty())
                .map(word -> word.toLowerCase(Locale.ROOT))
                .toList();
    }

    public void check(String content) {
        if (!enabled || content == null || content.isBlank()) {
            return;
        }
        String normalized = content.toLowerCase(Locale.ROOT)
                .replaceAll("[\\s\\p{Z}*._\\-]", "");
        for (String word : bannedWords) {
            if (normalized.contains(word.replaceAll("[\\s*._\\-]", ""))) {
                throw new BizException(ErrorCode.BAD_REQUEST, "内容包含敏感词，请修改后再发送");
            }
        }
    }
}
