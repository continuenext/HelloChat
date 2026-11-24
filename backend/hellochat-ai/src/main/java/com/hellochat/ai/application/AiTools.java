package com.hellochat.ai.application;

import org.springframework.ai.tool.annotation.Tool;
import org.springframework.ai.tool.annotation.ToolParam;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;

@Component
public class AiTools {

    private final RagService ragService;
    private final SkillService skillService;

    public AiTools(RagService ragService, SkillService skillService) {
        this.ragService = ragService;
        this.skillService = skillService;
    }

    @Tool(name = "searchKnowledge", description = "检索 HelloChat 内部知识库，回答产品、功能、架构问题时优先调用")
    public String searchKnowledge(
            @ToolParam(description = "要检索的问题或关键词") String query) {
        if (!ragService.isReady()) {
            return "知识库当前未启用";
        }
        List<String> hits = ragService.search(query);
        if (hits.isEmpty()) {
            return "知识库没有找到相关内容";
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
