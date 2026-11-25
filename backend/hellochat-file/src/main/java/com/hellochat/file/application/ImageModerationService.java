package com.hellochat.file.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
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
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 图片内容审核：用 DashScope 多模态模型做基础安全分类。
 * 未配置 Key 时 fail-open，不阻塞上传；模型异常时默认放行并记录告警。
 */
@Service
public class ImageModerationService {

    private static final Logger log = LoggerFactory.getLogger(ImageModerationService.class);
    private static final String PROMPT = """
            你是内容安全审核员。判断这张图片是否包含以下违规内容：
            色情裸露、性暗示、暴力血腥、恐怖主义、毒品、赌博、违法广告、二维码或联系方式引流。
            如果安全，只输出 SAFE。
            如果违规，只输出 UNSAFE，并附一个简短中文原因。
            不要输出其他解释。
            """;

    private final boolean enabled;
    private final boolean failClosed;
    private final String apiKey;
    private final String endpoint;
    private final String model;
    private final Duration timeout;
    private final ObjectMapper objectMapper;
    private final Counter safeCounter;
    private final Counter unsafeCounter;
    private final Counter errorCounter;
    private HttpClient httpClient;

    public ImageModerationService(
            @Value("${app.moderation.image.enabled:true}") boolean enabled,
            @Value("${app.moderation.image.fail-closed:false}") boolean failClosed,
            @Value("${app.moderation.image.api-key:}") String apiKey,
            @Value("${app.moderation.image.base-url:https://dashscope.aliyuncs.com/compatible-mode/v1}") String baseUrl,
            @Value("${app.moderation.image.model:qwen3-vl-plus}") String model,
            @Value("${app.moderation.image.timeout-seconds:30}") int timeoutSeconds,
            ObjectMapper objectMapper,
            MeterRegistry meterRegistry) {
        this.enabled = enabled;
        this.failClosed = failClosed;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.endpoint = baseUrl.replaceAll("/+$", "") + "/chat/completions";
        this.model = model;
        this.timeout = Duration.ofSeconds(Math.max(5, timeoutSeconds));
        this.objectMapper = objectMapper;
        this.safeCounter = Counter.builder("hellochat.moderation.image")
                .tag("result", "safe").register(meterRegistry);
        this.unsafeCounter = Counter.builder("hellochat.moderation.image")
                .tag("result", "unsafe").register(meterRegistry);
        this.errorCounter = Counter.builder("hellochat.moderation.image")
                .tag("result", "error").register(meterRegistry);
    }

    @PostConstruct
    public void init() {
        this.httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
        log.info("Image moderation: enabled={}, model={}, keyConfigured={}, failClosed={}",
                enabled, model, !apiKey.isBlank(), failClosed);
    }

    public void check(byte[] bytes, String contentType) {
        if (!enabled || apiKey.isBlank() || bytes == null || bytes.length == 0) {
            return;
        }
        try {
            String mediaType = contentType == null || contentType.isBlank()
                    ? "image/jpeg" : contentType.split(";")[0].trim();
            String dataUrl = "data:" + mediaType + ";base64,"
                    + Base64.getEncoder().encodeToString(bytes);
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
            body.put("max_tokens", 120);
            HttpRequest request = HttpRequest.newBuilder(URI.create(endpoint))
                    .timeout(timeout)
                    .header("Authorization", "Bearer " + apiKey)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(
                            objectMapper.writeValueAsString(body)))
                    .build();
            HttpResponse<String> response = httpClient.send(request,
                    HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                handleError("HTTP " + response.statusCode());
                return;
            }
            JsonNode root = objectMapper.readTree(response.body());
            String result = root.path("choices").path(0).path("message").path("content").asText("");
            String upper = result.toUpperCase();
            if (upper.contains("UNSAFE") || result.contains("违规")
                    || result.contains("色情") || result.contains("暴力")
                    || result.contains("血腥") || result.contains("恐怖")
                    || result.contains("毒品") || result.contains("裸露")) {
                unsafeCounter.increment();
                throw new BizException(ErrorCode.BAD_REQUEST, "图片未通过内容审核");
            }
            safeCounter.increment();
        } catch (BizException ex) {
            throw ex;
        } catch (Exception ex) {
            handleError(ex.getMessage());
        }
    }

    private void handleError(String error) {
        errorCounter.increment();
        log.warn("image moderation failed: {}", error);
        if (failClosed) {
            throw new BizException(ErrorCode.BAD_REQUEST, "图片审核服务暂不可用，请稍后重试");
        }
    }
}
