package com.hellochat.ai.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 扫描版 PDF 的页级 OCR。使用 DashScope 的 qwen-vl-ocr 多模态接口，
 * 不依赖宿主机安装 Tesseract；失败时返回 null，由解析器决定是否继续。
 */
@Service
public class PdfOcrService {

    private static final Logger log = LoggerFactory.getLogger(PdfOcrService.class);
    private static final String PROMPT = """
            逐字提取这张扫描页中的全部文字，保持原有阅读顺序和段落。
            不要总结、不要翻译、不要解释，不要输出 Markdown 代码块。
            只返回页面中的文字；没有文字时返回空字符串。
            """;

    private final boolean enabled;
    private final String apiKey;
    private final String endpoint;
    private final String model;
    private final Duration timeout;
    private final int maxTokens;
    private final ObjectMapper objectMapper;
    private final AiUsageService usageService;
    private final Counter successCounter;
    private final Counter failureCounter;
    private HttpClient httpClient;

    public PdfOcrService(@Value("${app.ai.ocr.enabled:true}") boolean enabled,
                         @Value("${app.ai.ocr.api-key:}") String apiKey,
                         @Value("${app.ai.ocr.base-url:https://dashscope.aliyuncs.com/compatible-mode/v1}") String baseUrl,
                         @Value("${app.ai.ocr.model:qwen-vl-ocr}") String model,
                         @Value("${app.ai.ocr.timeout-seconds:60}") int timeoutSeconds,
                         @Value("${app.ai.ocr.max-tokens:4096}") int maxTokens,
                         ObjectMapper objectMapper,
                         AiUsageService usageService,
                         MeterRegistry meterRegistry) {
        this.enabled = enabled;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.endpoint = baseUrl.replaceAll("/+$", "") + "/chat/completions";
        this.model = model;
        this.timeout = Duration.ofSeconds(Math.max(10, timeoutSeconds));
        this.maxTokens = Math.max(512, maxTokens);
        this.objectMapper = objectMapper;
        this.usageService = usageService;
        this.successCounter = Counter.builder("hellochat.ai.ocr.requests")
                .tag("outcome", "success").register(meterRegistry);
        this.failureCounter = Counter.builder("hellochat.ai.ocr.requests")
                .tag("outcome", "failed").register(meterRegistry);
    }

    @PostConstruct
    public void init() {
        this.httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
        log.info("PDF OCR: enabled={}, model={}, keyConfigured={}",
                enabled, model, !apiKey.isBlank());
    }

    public boolean isAvailable() {
        return enabled && !apiKey.isBlank();
    }

    public String recognize(BufferedImage image) {
        if (!isAvailable() || image == null) {
            return null;
        }
        long start = System.nanoTime();
        try {
            ByteArrayOutputStream png = new ByteArrayOutputStream();
            ImageIO.write(image, "png", png);
            String dataUrl = "data:image/png;base64,"
                    + Base64.getEncoder().encodeToString(png.toByteArray());

            Map<String, Object> imagePart = new LinkedHashMap<>();
            imagePart.put("type", "image_url");
            imagePart.put("image_url", Map.of("url", dataUrl));
            Map<String, Object> textPart = new LinkedHashMap<>();
            textPart.put("type", "text");
            textPart.put("text", PROMPT);
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("model", model);
            body.put("messages", List.of(Map.of("role", "user",
                    "content", List.of(imagePart, textPart))));
            body.put("temperature", 0);
            body.put("max_tokens", maxTokens);

            HttpRequest request = HttpRequest.newBuilder(URI.create(endpoint))
                    .timeout(timeout)
                    .header("Authorization", "Bearer " + apiKey)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)))
                    .build();
            HttpResponse<String> response = httpClient.send(request,
                    HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                failureCounter.increment();
                log.warn("PDF OCR HTTP failed: status={}", response.statusCode());
                return null;
            }
            JsonNode root = objectMapper.readTree(response.body());
            String content = messageText(root.path("choices").path(0).path("message").path("content"));
            usageService.recordOcr(model, root.path("usage").path("total_tokens").asLong(0));
            successCounter.increment();
            return content;
        } catch (Exception ex) {
            failureCounter.increment();
            log.warn("PDF OCR failed: {}", ex.getMessage());
            return null;
        } finally {
            log.debug("PDF OCR page finished in {} ms",
                    (System.nanoTime() - start) / 1_000_000);
        }
    }

    private String messageText(JsonNode content) {
        if (content.isTextual()) {
            return content.asText().trim();
        }
        if (content.isArray()) {
            StringBuilder text = new StringBuilder();
            for (JsonNode part : content) {
                if (part.isTextual()) {
                    text.append(part.asText());
                } else if (part.path("text").isTextual()) {
                    text.append(part.path("text").asText());
                }
            }
            return text.toString().trim();
        }
        return "";
    }
}
