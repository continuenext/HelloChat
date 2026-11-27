package com.hellochat.ai.application;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RagServiceKeywordFilterTest {

    @Test
    void functionWordBigramsDoNotMatchUnrelatedDocument() {
        String osText = "在分段式存储管理系统中，为每个分段分配一个连续的分区，进程中的每个段可以离散地移入内存。";
        assertFalse(RagService.hasTermOverlap(
                RagService.queryTerms("笼养的也会吗，为什么"), osText));
    }

    @Test
    void meaningfulTopicStillMatches() {
        String osText = "操作系统进程与线程的区别，进程同步与互斥，死锁的必要条件。";
        assertTrue(RagService.hasTermOverlap(
                RagService.queryTerms("操作系统进程和线程的区别"), osText));
    }
}
