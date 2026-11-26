package com.hellochat.ai.application;

import com.hellochat.ai.api.dto.AiQuotaResponse;
import com.hellochat.ai.api.dto.AiUsageResponse;
import com.hellochat.ai.domain.AiUsageDaily;
import com.hellochat.ai.infrastructure.mapper.AiUsageMapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.event.NotificationEvent;
import com.hellochat.common.exception.BizException;
import com.hellochat.user.application.UserService;
import com.hellochat.user.domain.User;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * AI 调用用量与成本。Embedding / 重排 / OCR 的 token 先记 MySQL 日聚合，
 * 同时暴露 Prometheus 指标；预算超限时给管理员发站内通知。
 */
@Service
public class AiUsageService {

    public static final String TYPE_CHAT = "CHAT";
    public static final String TYPE_EMBEDDING = "EMBEDDING";
    public static final String TYPE_RERANK = "RERANK";
    public static final String TYPE_OCR = "OCR";

    private static final Logger log = LoggerFactory.getLogger(AiUsageService.class);

    private final AiUsageMapper usageMapper;
    private final UserService userService;
    private final StringRedisTemplate redisTemplate;
    private final ApplicationEventPublisher eventPublisher;
    private final MeterRegistry meterRegistry;
    private final BigDecimal chatInputPrice;
    private final BigDecimal chatOutputPrice;
    private final BigDecimal embeddingPrice;
    private final BigDecimal rerankPrice;
    private final BigDecimal ocrPrice;
    private final long dailyTokenBudget;
    private final long dailyChatTokensPerUser;
    private final BigDecimal monthlyCostBudget;
    private final String alertAdminUsernames;

    public AiUsageService(AiUsageMapper usageMapper,
                          UserService userService,
                          StringRedisTemplate redisTemplate,
                          ApplicationEventPublisher eventPublisher,
                          MeterRegistry meterRegistry,
                          @Value("${app.ai.usage.chat-input-price-per-million:2}") BigDecimal chatInputPrice,
                          @Value("${app.ai.usage.chat-output-price-per-million:8}") BigDecimal chatOutputPrice,
                          @Value("${app.ai.usage.embedding-price-per-million:0.5}") BigDecimal embeddingPrice,
                          @Value("${app.ai.usage.rerank-price-per-million:0.8}") BigDecimal rerankPrice,
                          @Value("${app.ai.usage.ocr-price-per-million:5}") BigDecimal ocrPrice,
                          @Value("${app.ai.usage.daily-token-budget:2000000}") long dailyTokenBudget,
                          @Value("${app.ai.usage.daily-chat-tokens-per-user:200000}") long dailyChatTokensPerUser,
                          @Value("${app.ai.usage.monthly-cost-cny:50}") BigDecimal monthlyCostBudget,
                          @Value("${app.ai.usage.alert-admin-usernames:demo001,zbz}") String alertAdminUsernames) {
        this.usageMapper = usageMapper;
        this.userService = userService;
        this.redisTemplate = redisTemplate;
        this.eventPublisher = eventPublisher;
        this.meterRegistry = meterRegistry;
        this.chatInputPrice = chatInputPrice;
        this.chatOutputPrice = chatOutputPrice;
        this.embeddingPrice = embeddingPrice;
        this.rerankPrice = rerankPrice;
        this.ocrPrice = ocrPrice;
        this.dailyTokenBudget = Math.max(0, dailyTokenBudget);
        this.dailyChatTokensPerUser = Math.max(0, dailyChatTokensPerUser);
        this.monthlyCostBudget = monthlyCostBudget == null ? BigDecimal.ZERO : monthlyCostBudget;
        this.alertAdminUsernames = alertAdminUsernames;
    }

    public void recordChat(Long userId, String model, long promptTokens, long completionTokens) {
        record(TYPE_CHAT, model, promptTokens, completionTokens);
        if (userId == null || promptTokens + completionTokens <= 0) {
            return;
        }
        try {
            String key = quotaKey(userId);
            Long used = redisTemplate.opsForValue().increment(key, promptTokens + completionTokens);
            if (used != null && used == promptTokens + completionTokens) {
                redisTemplate.expire(key, quotaTtl());
            }
        } catch (Exception ex) {
            log.warn("AI quota increment failed: userId={}, error={}", userId, ex.getMessage());
        }
    }

    /**
     * 用户每日 Chat token 硬配额；0 表示不限制。
     * Redis 故障时 fail-open，可用性优先，费用由供应商侧预算兜底。
     */
    public void checkChatQuota(Long userId) {
        if (userId == null || dailyChatTokensPerUser <= 0) {
            return;
        }
        try {
            String raw = redisTemplate.opsForValue().get(quotaKey(userId));
            long used = raw == null ? 0 : Long.parseLong(raw);
            if (used >= dailyChatTokensPerUser) {
                Counter.builder("hellochat.ai.quota.rejected")
                        .register(meterRegistry).increment();
                throw new BizException(ErrorCode.TOO_MANY_REQUESTS,
                        "今日 AI 额度已用完，请明天再试");
            }
        } catch (BizException ex) {
            throw ex;
        } catch (Exception ex) {
            log.warn("AI quota check failed, fail-open: userId={}, error={}", userId, ex.getMessage());
        }
    }

    public long chatQuotaUsed(Long userId) {
        if (userId == null || dailyChatTokensPerUser <= 0) {
            return 0;
        }
        try {
            String raw = redisTemplate.opsForValue().get(quotaKey(userId));
            return raw == null ? 0 : Long.parseLong(raw);
        } catch (Exception ex) {
            return 0;
        }
    }

    public long chatQuotaLimit() {
        return dailyChatTokensPerUser;
    }

    public AiQuotaResponse quota(Long userId) {
        long limit = chatQuotaLimit();
        long used = chatQuotaUsed(userId);
        return new AiQuotaResponse(limit, used, Math.max(0, limit - used),
                LocalDate.now().toString());
    }

    private String quotaKey(Long userId) {
        return "ai:quota:chat:" + userId + ":" + LocalDate.now();
    }

    private Duration quotaTtl() {
        LocalDateTime tomorrow = LocalDate.now().plusDays(1).atStartOfDay();
        return Duration.between(LocalDateTime.now(), tomorrow).plusHours(1);
    }

    public void recordEmbedding(String model, long tokens) {
        record(TYPE_EMBEDDING, model, tokens, 0);
    }

    public void recordRerank(String model, long tokens) {
        record(TYPE_RERANK, model, tokens, 0);
    }

    public void recordOcr(String model, long tokens) {
        record(TYPE_OCR, model, tokens, 0);
    }

    private void record(String type, String model, long inputTokens, long outputTokens) {
        if (inputTokens <= 0 && outputTokens <= 0) {
            return;
        }
        String safeModel = model == null || model.isBlank() ? "unknown" : model;
        if (safeModel.length() > 64) {
            safeModel = safeModel.substring(0, 64);
        }
        try {
            Counter.builder("hellochat.ai.usage.tokens")
                    .tag("type", type)
                    .tag("model", safeModel)
                    .register(meterRegistry)
                    .increment(inputTokens + outputTokens);
            Counter.builder("hellochat.ai.usage.requests")
                    .tag("type", type)
                    .tag("model", safeModel)
                    .register(meterRegistry)
                    .increment();
            usageMapper.add(LocalDate.now(), type, safeModel,
                    inputTokens, outputTokens, costMicros(type, inputTokens, outputTokens));
        } catch (Exception ex) {
            log.warn("AI usage record failed: type={}, model={}, input={}, output={}, error={}",
                    type, safeModel, inputTokens, outputTokens, ex.getMessage());
        }
    }

    private long costMicros(String type, long inputTokens, long outputTokens) {
        if (TYPE_CHAT.equals(type)) {
            return tokensCostMicros(chatInputPrice, inputTokens)
                    + tokensCostMicros(chatOutputPrice, outputTokens);
        }
        BigDecimal price = switch (type) {
            case TYPE_RERANK -> rerankPrice;
            case TYPE_OCR -> ocrPrice;
            default -> embeddingPrice;
        };
        return tokensCostMicros(price, inputTokens);
    }

    private long tokensCostMicros(BigDecimal price, long tokens) {
        if (price == null || price.signum() <= 0 || tokens <= 0) {
            return 0;
        }
        // 单价单位是“元/百万 token”，换算成微元时恰好等于 tokens * price
        return price.multiply(BigDecimal.valueOf(tokens))
                .setScale(0, RoundingMode.HALF_UP)
                .longValueExact();
    }

    public AiUsageResponse summary(int days) {
        int window = Math.max(1, Math.min(days, 90));
        LocalDate today = LocalDate.now();
        LocalDate daysStart = today.minusDays(window - 1L);
        LocalDate monthStart = today.withDayOfMonth(1);
        LocalDate start = daysStart.isBefore(monthStart) ? daysStart : monthStart;
        List<AiUsageDaily> rows = usageMapper.since(start);

        long todayTokens = 0;
        long monthTokens = 0;
        long monthMicros = 0;
        for (AiUsageDaily row : rows) {
            LocalDate date = row.getUsageDate();
            long tokens = (row.getInputTokens() == null ? 0 : row.getInputTokens())
                    + (row.getOutputTokens() == null ? 0 : row.getOutputTokens());
            long micros = row.getCostMicros() == null ? 0 : row.getCostMicros();
            if (today.equals(date)) {
                todayTokens += tokens;
            }
            if (!date.isBefore(monthStart)) {
                monthTokens += tokens;
                monthMicros += micros;
            }
        }
        BigDecimal monthCost = BigDecimal.valueOf(monthMicros, 6);
        List<AiUsageResponse.AiUsageItem> items = rows.stream()
                .filter(row -> row.getUsageDate() != null && !row.getUsageDate().isBefore(daysStart))
                .map(row -> new AiUsageResponse.AiUsageItem(
                        row.getUsageDate().toString(),
                        row.getUsageType(),
                        row.getModel(),
                        row.getRequestCount() == null ? 0 : row.getRequestCount(),
                        row.getInputTokens() == null ? 0 : row.getInputTokens(),
                        row.getOutputTokens() == null ? 0 : row.getOutputTokens(),
                        BigDecimal.valueOf(row.getCostMicros() == null ? 0 : row.getCostMicros(), 6)))
                .toList();
        return new AiUsageResponse(
                todayTokens,
                monthTokens,
                monthCost,
                dailyTokenBudget,
                monthlyCostBudget,
                dailyTokenBudget > 0 && todayTokens >= dailyTokenBudget,
                monthlyCostBudget.signum() > 0 && monthCost.compareTo(monthlyCostBudget) >= 0,
                items);
    }

    @Scheduled(fixedDelayString = "${app.ai.usage.alert-check-interval-ms:600000}",
            initialDelayString = "${app.ai.usage.alert-initial-delay-ms:30000}")
    public void checkBudget() {
        try {
            AiUsageResponse summary = summary(31);
            if (summary.dailyBudgetExceeded()) {
                alertOnce("daily:" + LocalDate.now(),
                        "AI 每日 token 预算已用尽",
                        "今日已使用 " + summary.todayTokens() + " tokens，预算 "
                                + summary.dailyTokenBudget() + "。建议检查知识库任务或调整预算。");
            }
            if (summary.monthlyBudgetExceeded()) {
                alertOnce("monthly:" + LocalDate.now().withDayOfMonth(1),
                        "AI 本月费用预算已超限",
                        "本月 AI 成本约 ¥" + summary.monthCostCny().setScale(2, RoundingMode.HALF_UP)
                                + "，预算 ¥" + summary.monthlyCostBudgetCny().setScale(2, RoundingMode.HALF_UP)
                                + "。请检查 Embedding / 重排 / OCR 调用。");
            }
        } catch (Exception ex) {
            log.warn("AI usage budget check failed: {}", ex.getMessage());
        }
    }

    private void alertOnce(String keySuffix, String title, String content) {
        String key = "ai:usage:alert:" + keySuffix;
        Boolean created = redisTemplate.opsForValue()
                .setIfAbsent(key, "1", Duration.ofHours(12));
        if (!Boolean.TRUE.equals(created)) {
            return;
        }
        log.warn("AI usage alert: {}", title);
        for (String username : alertAdminUsernames.split(",")) {
            String value = username.trim();
            if (value.isEmpty()) {
                continue;
            }
            User user = userService.findByUsername(value);
            if (user != null) {
                eventPublisher.publishEvent(new NotificationEvent(
                        user.getId(), NotificationEvent.AI_USAGE_ALERT,
                        title, content, null));
            }
        }
    }
}
