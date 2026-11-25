package com.hellochat.ai.application;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.chat.model.ToolContext;
import org.springframework.ai.mcp.SyncMcpToolCallbackProvider;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.ai.tool.definition.ToolDefinition;
import org.springframework.ai.tool.metadata.ToolMetadata;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * MCP 工具白名单与审计包装。
 *
 * <p>不把 MCP 服务端发现的所有工具直接交给模型：只放行配置中的安全工具，
 * 限制返回长度并记录调用耗时，降低提示注入与超长工具结果的风险。</p>
 */
@Component
public class McpToolCatalog {

    private static final Logger log = LoggerFactory.getLogger(McpToolCatalog.class);
    private static final int MAX_RESULT_CHARS = 6000;

    private final ToolCallback[] callbacks;
    private final List<String> names;
    private final MeterRegistry meterRegistry;

    public McpToolCatalog(ObjectProvider<SyncMcpToolCallbackProvider> provider,
                          @Value("${app.ai.mcp.allowed-tools:clock_now,calculator,server_stats}") String allowedTools,
                          MeterRegistry meterRegistry) {
        this.meterRegistry = meterRegistry;
        SyncMcpToolCallbackProvider mcpProvider = provider.getIfAvailable();
        if (mcpProvider == null) {
            this.callbacks = new ToolCallback[0];
            this.names = List.of();
            log.info("MCP tool provider not available");
            return;
        }
        Set<String> allowed = Arrays.stream(allowedTools.split(","))
                .map(String::trim)
                .filter(value -> !value.isEmpty())
                .collect(Collectors.toSet());
        List<ToolCallback> discovered = Arrays.asList(mcpProvider.getToolCallbacks());
        if (allowed.isEmpty()) {
            // 白名单为空时绝不能放行全部工具：配置错误必须 fail-closed
            this.callbacks = new ToolCallback[0];
            this.names = List.of();
            log.warn("MCP allowed-tools is empty; all MCP tools are disabled");
            return;
        }
        List<ToolCallback> filtered = new ArrayList<>();
        for (ToolCallback callback : discovered) {
            String name = callback.getToolDefinition().name();
            if (isAllowed(name, allowed)) {
                filtered.add(new AuditedToolCallback(callback));
            }
        }
        this.callbacks = filtered.toArray(ToolCallback[]::new);
        this.names = filtered.stream()
                .map(callback -> callback.getToolDefinition().name())
                .toList();
        log.info("MCP tools loaded: discovered={}, allowed={}", discovered.stream()
                .map(callback -> callback.getToolDefinition().name()).toList(), names);
    }

    public ToolCallback[] callbacks() {
        return callbacks.clone();
    }

    public List<String> names() {
        return names;
    }

    private boolean isAllowed(String name, Set<String> allowed) {
        String normalized = name.replace('-', '_');
        for (String candidate : allowed) {
            String target = candidate.replace('-', '_');
            if (normalized.equals(target)
                    || normalized.endsWith("_" + target)
                    || normalized.endsWith("__" + target)) {
                return true;
            }
        }
        return false;
    }

    private final class AuditedToolCallback implements ToolCallback {

        private final ToolCallback delegate;

        private AuditedToolCallback(ToolCallback delegate) {
            this.delegate = delegate;
        }

        @Override
        public ToolDefinition getToolDefinition() {
            return delegate.getToolDefinition();
        }

        @Override
        public ToolMetadata getToolMetadata() {
            return delegate.getToolMetadata();
        }

        @Override
        public String call(String toolInput) {
            return auditedCall(toolInput, null);
        }

        @Override
        public String call(String toolInput, ToolContext toolContext) {
            return auditedCall(toolInput, toolContext);
        }

        private String auditedCall(String toolInput, ToolContext toolContext) {
            String name = delegate.getToolDefinition().name();
            long start = System.nanoTime();
            String outcome = "ok";
            try {
                String result = toolContext == null
                        ? delegate.call(toolInput)
                        : delegate.call(toolInput, toolContext);
                if (result != null && result.length() > MAX_RESULT_CHARS) {
                    result = result.substring(0, MAX_RESULT_CHARS) + "\n[工具结果已截断]";
                }
                return result;
            } catch (RuntimeException ex) {
                outcome = "error";
                // 把工具错误作为模型可见的反馈返回，让模型在同一轮修正参数或换工具，
                // 而不是让整次对话直接失败。
                String message = ex.getMessage() == null
                        ? ex.getClass().getSimpleName() : ex.getMessage();
                if (message.length() > 300) {
                    message = message.substring(0, 300) + "…";
                }
                log.warn("MCP tool call failed: tool={}, error={}", name, message);
                return "工具调用失败：" + message
                        + "。请检查参数后重试；如果仍失败，请改用其他工具或直接回答。";
            } finally {
                long elapsedMs = (System.nanoTime() - start) / 1_000_000;
                Counter.builder("hellochat.ai.mcp.tool.calls")
                        .tag("tool", name)
                        .tag("outcome", outcome)
                        .register(meterRegistry)
                        .increment();
                log.info("MCP tool call: tool={}, elapsedMs={}, outcome={}", name, elapsedMs, outcome);
            }
        }
    }
}
