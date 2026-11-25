package com.hellochat.ai.domain;

import java.time.LocalDate;

/**
 * hc_ai_usage_daily 的查询投影；按天/类型/模型聚合。
 */
public class AiUsageDaily {

    private LocalDate usageDate;
    private String usageType;
    private String model;
    private Long requestCount;
    private Long inputTokens;
    private Long outputTokens;
    private Long costMicros;

    public LocalDate getUsageDate() { return usageDate; }
    public void setUsageDate(LocalDate usageDate) { this.usageDate = usageDate; }
    public String getUsageType() { return usageType; }
    public void setUsageType(String usageType) { this.usageType = usageType; }
    public String getModel() { return model; }
    public void setModel(String model) { this.model = model; }
    public Long getRequestCount() { return requestCount; }
    public void setRequestCount(Long requestCount) { this.requestCount = requestCount; }
    public Long getInputTokens() { return inputTokens; }
    public void setInputTokens(Long inputTokens) { this.inputTokens = inputTokens; }
    public Long getOutputTokens() { return outputTokens; }
    public void setOutputTokens(Long outputTokens) { this.outputTokens = outputTokens; }
    public Long getCostMicros() { return costMicros; }
    public void setCostMicros(Long costMicros) { this.costMicros = costMicros; }
}
