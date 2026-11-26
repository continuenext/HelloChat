package com.hellochat.ai.application;

import com.hellochat.ai.api.dto.AiChatTurn;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class QueryRewriterTest {

    private static final List<AiChatTurn> HISTORY = List.of(
            new AiChatTurn("user", "彩虹计划的内部代号是什么？", "2026-11-27T00:00:00"),
            new AiChatTurn("assistant", "HC-RAINBOW-2026", "2026-11-27T00:00:01"));

    @Test
    void standaloneShortQuestionIsNotMergedWithPreviousTopic() {
        String rewritten = QueryRewriter.rewrite("蓝海计划的预算上限是多少？", HISTORY);
        assertEquals("蓝海计划的预算上限是多少？", rewritten);
    }

    @Test
    void pronounFollowUpKeepsPreviousTopic() {
        String rewritten = QueryRewriter.rewrite("它什么时候上线？", HISTORY);
        assertEquals("彩虹计划的内部代号是什么？ 它什么时候上线？", rewritten);
    }

    @Test
    void omittedSubjectFollowUpKeepsPreviousTopic() {
        assertEquals("彩虹计划的内部代号是什么？ 那预算呢？",
                QueryRewriter.rewrite("那预算呢？", HISTORY));
        assertEquals("彩虹计划的内部代号是什么？ 为什么？",
                QueryRewriter.rewrite("为什么？", HISTORY));
    }

    @Test
    void greetingPrefixIsRemoved() {
        assertEquals("彩虹计划的内部代号是什么？",
                QueryRewriter.rewrite("请问，彩虹计划的内部代号是什么？", List.of()));
    }

    @Test
    void unrelatedWordContainingHeIsNotTreatedAsPronoun() {
        assertFalse(QueryRewriter.isFollowUp("其他计划的预算是多少？"));
    }

    @Test
    void noHistoryLeavesStandaloneQuestionUntouched() {
        assertTrue(QueryRewriter.rewrite("预算呢？", List.of()).equals("预算呢？"));
    }
}
