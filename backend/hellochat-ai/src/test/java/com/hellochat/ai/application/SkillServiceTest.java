package com.hellochat.ai.application;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertTrue;

class SkillServiceTest {

    @Test
    void loadsSkillCatalogAndBodies() {
        SkillService skills = new SkillService();
        skills.load();

        String catalog = skills.catalog();
        assertTrue(catalog.contains("kb-curator"), catalog);
        assertTrue(catalog.contains("meeting-notes"), catalog);
        assertTrue(catalog.contains("message-polish"), catalog);

        assertTrue(skills.load("meeting-notes").contains("会议纪要整理"));
        assertTrue(skills.load("message-polish").contains("消息润色"));
        assertTrue(skills.load("missing-skill").contains("技能不存在"));
    }
}
