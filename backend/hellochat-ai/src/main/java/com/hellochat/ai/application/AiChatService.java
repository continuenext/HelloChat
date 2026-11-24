package com.hellochat.ai.application;

import com.hellochat.ai.api.dto.AiChatRequest;
import com.hellochat.ai.api.dto.AiChatResponse;
import com.hellochat.ai.api.dto.AiChatTurn;
import com.hellochat.ai.api.dto.AiHistoryResponse;
import com.hellochat.ai.api.dto.AiKnowledgeRequest;
import com.hellochat.ai.api.dto.AiSearchResponse;
import com.hellochat.ai.api.dto.AiStatusResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.moderation.ContentModerationService;
import com.hellochat.common.ratelimit.RateLimitService;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.List;
import java.util.regex.Pattern;

@Service
public class AiChatService {

    private static final Logger log = LoggerFactory.getLogger(AiChatService.class);
    private static final Pattern SESSION_PATTERN = Pattern.compile("[A-Za-z0-9_-]{1,64}");
    private static final String DEFAULT_SESSION = "default";

    private final ChatClient chatClient;
    private final RagService ragService;
    private final SkillService skillService;
    private final AiTools aiTools;
    private final AiMemoryStore memoryStore;
    private final ContentModerationService moderationService;
    private final RateLimitService rateLimitService;
    private final MeterRegistry meterRegistry;
    private final boolean enabled;
    private final String modelName;
    private final Counter fallbackCounter;

    public AiChatService(ChatClient chatClient,
                         RagService ragService,
                         SkillService skillService,
                         AiTools aiTools,
                         AiMemoryStore memoryStore,
                         ContentModerationService moderationService,
                         RateLimitService rateLimitService,
                         MeterRegistry meterRegistry,
                         @Value("${app.ai.enabled:true}") boolean enabled,
                         @Value("${spring.ai.openai.chat.options.model:unknown}") String modelName) {
        this.chatClient = chatClient;
        this.ragService = ragService;
        this.skillService = skillService;
        this.aiTools = aiTools;
        this.memoryStore = memoryStore;
        this.moderationService = moderationService;
        this.rateLimitService = rateLimitService;
        this.meterRegistry = meterRegistry;
        this.enabled = enabled;
        this.modelName = modelName;
        this.fallbackCounter = Counter.builder("hellochat.ai.fallback").register(meterRegistry);
    }

    public AiChatResponse chat(Long userId, AiChatRequest request) {
        if (!enabled) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "AI 助手未启用");
        }
        String sessionId = normalizeSession(request.sessionId());
        String message = request.message().trim();
        moderationService.check(message);
        rateLimitService.check("rl:ai_chat:" + userId, 20, Duration.ofMinutes(1));

        List<AiChatTurn> history = memoryStore.history(userId, sessionId, 20);
        List<String> knowledge = ragService.search(message);
        String system = buildSystemPrompt(knowledge);
        String prompt = buildPrompt(history, message);
        long start = System.nanoTime();
        String outcome = "ok";
        try {
            String answer = chatClient.prompt()
                    .system(system)
                    .user(prompt)
                    .tools(aiTools)
                    .call()
                    .content();
            if (answer == null || answer.isBlank()) {
                throw new IllegalStateException("empty model response");
            }
            memoryStore.append(userId, sessionId, "user", message);
            memoryStore.append(userId, sessionId, "assistant", answer);
            return new AiChatResponse(sessionId, answer, true);
        } catch (Exception ex) {
            outcome = "fallback";
            fallbackCounter.increment();
            log.warn("AI chat model failed: model={}, error={}", modelName, ex.getMessage());
            String answer = "AI 模型暂不可用（当前模型或额度未配置）。"
                    + "请检查 AI_API_KEY / AI_CHAT_MODEL 配置后重试。";
            memoryStore.append(userId, sessionId, "user", message);
            memoryStore.append(userId, sessionId, "assistant", answer);
            return new AiChatResponse(sessionId, answer, false);
        } finally {
            Timer.builder("hellochat.ai.chat")
                    .tag("model", modelName)
                    .tag("outcome", outcome)
                    .register(meterRegistry)
                    .record(System.nanoTime() - start, java.util.concurrent.TimeUnit.NANOSECONDS);
        }
    }

    public AiHistoryResponse history(Long userId, String sessionId) {
        String session = normalizeSession(sessionId);
        return new AiHistoryResponse(session, memoryStore.history(userId, session, 50));
    }

    public AiStatusResponse status() {
        return new AiStatusResponse(enabled, modelName, ragService.isReady());
    }

    public AiSearchResponse search(Long userId, String query) {
        moderationService.check(query);
        rateLimitService.check("rl:ai_search:" + userId, 60, Duration.ofMinutes(1));
        return new AiSearchResponse(ragService.search(query));
    }

    public void addKnowledge(Long userId, AiKnowledgeRequest request) {
        moderationService.check(request.content());
        rateLimitService.check("rl:ai_knowledge:" + userId, 10, Duration.ofHours(1));
        ragService.addDocument(request.title().trim(), request.content().trim());
    }

    private String normalizeSession(String sessionId) {
        if (sessionId == null || sessionId.isBlank()) {
            return DEFAULT_SESSION;
        }
        String value = sessionId.trim();
        if (!SESSION_PATTERN.matcher(value).matches()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "sessionId 只能包含字母、数字、下划线、短横线");
        }
        return value;
    }

    private String buildSystemPrompt(List<String> knowledge) {
        StringBuilder system = new StringBuilder("""
                你是 HelloChat 的智能助手，使用简体中文回答。
                回答要准确、简洁；不知道时明确说明，不要编造。
                你可以使用工具检索知识库、读取时间或加载技能。
                如果资料与问题无关，忽略资料。
                """);
        if (!skillService.catalog().isBlank()) {
            system.append('\n').append(skillService.catalog());
        }
        if (!knowledge.isEmpty()) {
            system.append("\n以下是检索到的参考资料：\n");
            for (int i = 0; i < knowledge.size(); i++) {
                system.append('[').append(i + 1).append("] ")
                        .append(knowledge.get(i)).append('\n');
            }
        }
        return system.toString();
    }

    private String buildPrompt(List<AiChatTurn> history, String message) {
        StringBuilder prompt = new StringBuilder();
        if (!history.isEmpty()) {
            prompt.append("最近对话：\n");
            for (AiChatTurn turn : history) {
                String content = turn.content() == null ? "" : turn.content();
                if (content.length() > 500) {
                    content = content.substring(0, 500) + "…";
                }
                prompt.append("user".equals(turn.role()) ? "用户：" : "助手：")
                        .append(content).append('\n');
            }
            prompt.append('\n');
        }
        prompt.append("当前用户问题：").append(message);
        return prompt.toString();
    }
}
