package com.hellochat.ai.application;

import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Skills 渐进式披露：系统提示只放技能目录，模型命中后再加载完整 SKILL.md。
 */
@Service
public class SkillService {

    private static final Logger log = LoggerFactory.getLogger(SkillService.class);
    private final Map<String, String> bodies = new LinkedHashMap<>();
    private String catalog = "";

    @PostConstruct
    public void load() {
        StringBuilder builder = new StringBuilder();
        try {
            Resource[] resources = new PathMatchingResourcePatternResolver()
                    .getResources("classpath*:skills/*/SKILL.md");
            for (Resource resource : resources) {
                String[] parts = resource.getContentAsString(StandardCharsets.UTF_8)
                        .replace("\r\n", "\n")
                        .split("(?m)^---\\s*$", 3);
                if (parts.length < 3) {
                    continue;
                }
                String name = value(parts[1], "name");
                String description = value(parts[1], "description");
                if (name.isBlank() || description.isBlank()) {
                    continue;
                }
                bodies.put(name, parts[2].trim());
                builder.append("- ").append(name).append(": ").append(description).append('\n');
            }
            if (!bodies.isEmpty()) {
                catalog = "可用技能：\n" + builder;
            }
            log.info("AI skills loaded: {}", bodies.keySet());
        } catch (Exception ex) {
            log.warn("AI skills load failed: {}", ex.getMessage());
        }
    }

    public String catalog() {
        return catalog;
    }

    public String load(String name) {
        String body = bodies.get(name);
        if (body == null) {
            return "技能不存在，可用技能：" + bodies.keySet();
        }
        return body;
    }

    private String value(String frontMatter, String key) {
        for (String line : frontMatter.split("\n")) {
            String trimmed = line.trim();
            if (trimmed.startsWith(key + ":")) {
                return trimmed.substring(key.length() + 1).trim();
            }
        }
        return "";
    }
}
