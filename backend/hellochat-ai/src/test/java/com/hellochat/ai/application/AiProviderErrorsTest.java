package com.hellochat.ai.application;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AiProviderErrorsTest {

    @Test
    void arrearageIsPermanent() {
        RuntimeException error = new RuntimeException("provider error",
                new IllegalStateException("{\"type\":\"Arrearage\",\"code\":\"Arrearage\"}"));
        assertTrue(AiProviderErrors.isPermanent(error));
        assertFalse(AiProviderErrors.isTransient(error));
        assertTrue(AiProviderErrors.userMessage(error).contains("欠费"));
    }

    @Test
    void invalidKeyIsPermanent() {
        assertTrue(AiProviderErrors.isPermanent(new RuntimeException("invalid_api_key")));
    }

    @Test
    void timeoutAndFiveHundredAreTransient() {
        assertTrue(AiProviderErrors.isTransient(new RuntimeException("read timed out")));
        assertTrue(AiProviderErrors.isTransient(new RuntimeException("HTTP 503 from provider")));
        assertFalse(AiProviderErrors.isPermanent(new RuntimeException("connection reset")));
    }

    @Test
    void unknownErrorIsNeitherPermanentNorTransient() {
        RuntimeException error = new RuntimeException("some business failure");
        assertFalse(AiProviderErrors.isPermanent(error));
        assertFalse(AiProviderErrors.isTransient(error));
    }
}
