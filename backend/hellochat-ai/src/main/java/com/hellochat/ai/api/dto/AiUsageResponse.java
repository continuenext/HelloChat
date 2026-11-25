package com.hellochat.ai.api.dto;

import java.math.BigDecimal;
import java.util.List;

public record AiUsageResponse(
        long todayTokens,
        long monthTokens,
        BigDecimal monthCostCny,
        long dailyTokenBudget,
        BigDecimal monthlyCostBudgetCny,
        boolean dailyBudgetExceeded,
        boolean monthlyBudgetExceeded,
        List<AiUsageItem> items
) {
    public record AiUsageItem(
            String date,
            String type,
            String model,
            long requestCount,
            long inputTokens,
            long outputTokens,
            BigDecimal costCny
    ) {
    }
}
