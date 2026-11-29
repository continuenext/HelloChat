package com.hellochat.ai.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.ai.api.dto.AiCitation;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * DashScope 文本重排。模型不可用时返回 RRF 融合结果，不阻塞问答。
 */
@Service
public class RerankService {

    private static final Logger log = LoggerFactory.getLogger(RerankService.class);

    private final boolean enabled;
    private final String apiKey;
    private final String baseUrl;
    private final String model;
    private final Duration timeout;
    private final double minRelevanceScore;
    private final double minTopScore;
    private final ObjectMapper objectMapper;
    private final AiUsageService usageService;
    private final MeterRegistry meterRegistry;
    private final Counter successCounter;
    private final Counter failureCounter;
    private final Counter filteredCounter;
    private final Counter topRescueCounter;
    private final Timer timer;
    private HttpClient httpClient;

    public RerankService(@Value("${app.ai.rerank.enabled:true}") boolean enabled,
                         @Value("${app.ai.rerank.api-key:}") String apiKey,
                         @Value("${app.ai.rerank.base-url:https://dashscope.aliyuncs.com/api/v1/services/rerank/text-rerank/text-rerank}") String baseUrl,
                         @Value("${app.ai.rerank.model:gte-rerank-v2}") String model,
                         @Value("${app.ai.rerank.timeout-seconds:8}") int timeoutSeconds,
                         @Value("${app.ai.rerank.min-relevance-score:0.2}") double minRelevanceScore,
                         @Value("${app.ai.rerank.min-top-score:0.15}") double minTopScore,
                         ObjectMapper objectMapper,
                         AiUsageService usageService,
                         MeterRegistry meterRegistry) {
        this.enabled = enabled;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.baseUrl = baseUrl;
        this.model = model;
        this.timeout = Duration.ofSeconds(Math.max(1, timeoutSeconds));
        this.minRelevanceScore = Math.max(0, minRelevanceScore);
        this.minTopScore = Math.max(0, minTopScore);
        this.objectMapper = objectMapper;
        this.usageService = usageService;
        this.meterRegistry = meterRegistry;
        this.successCounter = Counter.builder("hellochat.ai.rerank.requests")
                .tag("outcome", "success").register(meterRegistry);
        this.failureCounter = Counter.builder("hellochat.ai.rerank.requests")
                .tag("outcome", "fallback").register(meterRegistry);
        this.filteredCounter = Counter.builder("hellochat.ai.rerank.filtered")
                .register(meterRegistry);
        this.topRescueCounter = Counter.builder("hellochat.ai.rerank.top_rescue")
                .register(meterRegistry);
        this.timer = Timer.builder("hellochat.ai.rerank").register(meterRegistry);
    }

    @PostConstruct
    public void init() {
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(timeout)
                .build();
        log.info("AI rerank: enabled={}, model={}, keyConfigured={}",
                enabled, model, !apiKey.isBlank());
    }

    public List<AiCitation> rerank(String query, List<AiCitation> candidates, int maxResults) {
        if (!enabled || apiKey.isBlank() || candidates == null || candidates.isEmpty()) {
            return candidates == null ? List.of() : candidates.stream().limit(maxResults).toList();
        }
        long start = System.nanoTime();
        try {
            List<String> documents = candidates.stream()
                    .map(citation -> (citation.title() == null ? "" : citation.title()) + "\n"
                            + (citation.snippet() == null ? "" : citation.snippet()))
                    .toList();
            Map<String, Object> input = new LinkedHashMap<>();
            input.put("query", query);
            input.put("documents", documents);
            Map<String, Object> parameters = new LinkedHashMap<>();
            parameters.put("return_documents", false);
            parameters.put("top_n", Math.min(maxResults, candidates.size()));
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("model", model);
            body.put("input", input);
            body.put("parameters", parameters);

            HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl))
                    .timeout(timeout)
                    .header("Authorization", "Bearer " + apiKey)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)))
                    .build();
            HttpResponse<String> response = httpClient.send(request,
                    HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                failureCounter.increment();
                log.warn("AI rerank HTTP failed: status={}", response.statusCode());
                return candidates.stream().limit(maxResults).toList();
            }
            JsonNode root = objectMapper.readTree(response.body());
            JsonNode results = root.path("output").path("results");
            JsonNode usage = root.path("usage");
            usageService.recordRerank(model, usage.path("total_tokens").asLong(0));
            if (!results.isArray() || results.isEmpty()) {
                failureCounter.increment();
                return candidates.stream().limit(maxResults).toList();
            }
            List<Ranked> ranked = new ArrayList<>();
            for (JsonNode result : results) {
                int index = result.path("index").asInt(-1);
                double score = result.path("relevance_score").asDouble(0);
                if (index >= 0 && index < candidates.size()) {
                    ranked.add(new Ranked(candidates.get(index), score));
                }
            }
            ranked.sort(Comparator.comparingDouble(Ranked::score).reversed());
            successCounter.increment();
            // 重排分数低于阈值的结果通常是噪音：宁可不引用，也不要给模型错误上下文。
            int filtered = 0;
            List<Ranked> relevant = new ArrayList<>();
            for (Ranked item : ranked) {
                if (item.score() < minRelevanceScore) {
                    filtered++;
                    continue;
                }
                relevant.add(item);
            }
            if (relevant.isEmpty() && !ranked.isEmpty()
                    && ranked.get(0).score() >= minTopScore) {
                // 查询与切片措辞差异较大时，最高分可能略低于通用阈值；
                // 只保留 1 条“最高分候选”，避免整个召回为空，也不会引入多条噪音。
                relevant.add(ranked.get(0));
                topRescueCounter.increment();
                log.debug("AI rerank rescued top candidate: top={}, threshold={}",
                        ranked.get(0).score(), minRelevanceScore);
            }
            if (filtered > 0) {
                filteredCounter.increment(filtered);
                log.debug("AI rerank filtered {} low-relevance results: kept={}, top={}, threshold={}",
                        filtered, relevant.size(),
                        ranked.isEmpty() ? 0 : ranked.get(0).score(), minRelevanceScore);
            }
            return relevant.stream().limit(maxResults)
                    .map(item -> copyWithScore(item.citation(), item.score()))
                    .toList();
        } catch (Exception ex) {
            failureCounter.increment();
            log.warn("AI rerank failed, fallback to RRF: {}", ex.getMessage());
            return candidates.stream().limit(maxResults).toList();
        } finally {
            timer.record(System.nanoTime() - start, java.util.concurrent.TimeUnit.NANOSECONDS);
        }
    }

    private AiCitation copyWithScore(AiCitation citation, double score) {
        return new AiCitation(
                citation.title(), citation.snippet(), score,
                citation.documentId(), citation.kbId(), citation.pageNo(),
                citation.sectionTitle(), citation.chunkId(), citation.folderPath());
    }

    private record Ranked(AiCitation citation, double score) {
    }
}
