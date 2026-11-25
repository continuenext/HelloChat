package com.hellochat.ai.application;

import org.springframework.ai.chat.model.ToolContext;
import org.springframework.ai.tool.annotation.Tool;
import org.springframework.ai.tool.annotation.ToolParam;
import org.springframework.stereotype.Component;

import java.util.List;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;

@Component
public class AiTools {

    private final RagService ragService;
    private final KbScopeService kbScopeService;
    private final SkillService skillService;

    public AiTools(RagService ragService, KbScopeService kbScopeService,
                   SkillService skillService) {
        this.ragService = ragService;
        this.kbScopeService = kbScopeService;
        this.skillService = skillService;
    }

    @Tool(name = "searchKnowledge", description = "检索 HelloChat 内部知识库，回答产品、功能、架构问题时优先调用")
    public String searchKnowledge(
            @ToolParam(description = "要检索的问题或关键词") String query,
            ToolContext toolContext) {
        if (!ragService.isReady()) {
            return "知识库当前未启用";
        }
        Long userId = null;
        String sessionId = "default";
        if (toolContext != null) {
            Object value = toolContext.getContext().get("userId");
            if (value instanceof Number number) {
                userId = number.longValue();
            } else if (value != null) {
                try {
                    userId = Long.valueOf(value.toString());
                } catch (NumberFormatException ignored) {
                    // fall back to legacy search
                }
            }
            Object session = toolContext.getContext().get("sessionId");
            if (session != null && !session.toString().isBlank()) {
                sessionId = session.toString();
            }
        }
        List<String> hits = List.of();
        boolean defaultScope = false;
        if (userId != null) {
            KbScopeService.ResolvedScope scope = kbScopeService.resolve(userId, sessionId);
            defaultScope = scope.defaultScope();
            hits = ragService.searchInDocuments(query, scope.documentIds(), 4)
                    .stream().map(citation -> citation.snippet()).toList();
        }
        if (hits.isEmpty() && defaultScope) {
            hits = ragService.search(query);
        }
        if (hits.isEmpty()) {
            return "当前检索范围内没有找到相关内容";
        }
        StringBuilder builder = new StringBuilder("知识库检索结果：\n");
        for (int i = 0; i < hits.size(); i++) {
            builder.append('[').append(i + 1).append("] ").append(hits.get(i)).append('\n');
        }
        return builder.toString();
    }

    @Tool(name = "currentTime", description = "获取服务器当前日期和时间")
    public String currentTime() {
        return LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
    }

    @Tool(name = "loadSkill", description = "加载一个技能的完整操作说明；只有命中技能目录时才调用")
    public String loadSkill(
            @ToolParam(description = "技能名，例如 kb-curator") String skillName) {
        return skillService.load(skillName);
    }
}
