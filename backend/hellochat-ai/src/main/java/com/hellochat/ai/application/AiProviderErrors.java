package com.hellochat.ai.application;

import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;

/**
 * 供应商错误的可重试性判断。
 *
 * <p>账户欠费、鉴权失败、参数非法等 4xx 错误重试不会成功，必须快速失败；
 * 超时、连接失败、429、5xx 才值得退避重试。</p>
 */
public final class AiProviderErrors {

    private AiProviderErrors() {
    }

    public static boolean isPermanent(Throwable error) {
        for (Throwable current = error; current != null; current = current.getCause()) {
            String name = current.getClass().getSimpleName();
            if (name.contains("Authentication")
                    || name.contains("PermissionDenied")
                    || name.contains("InvalidRequest")
                    || name.contains("NonTransient")) {
                return true;
            }
            String message = current.getMessage() == null ? "" : current.getMessage().toLowerCase();
            if (message.contains("arrearage")
                    || message.contains("overdue")
                    || message.contains("account is in good standing")
                    || message.contains("insufficient_quota")
                    || message.contains("invalid_api_key")
                    || message.contains("invalid api key")
                    || message.contains("unauthorized")
                    || message.contains("forbidden")) {
                return true;
            }
        }
        return false;
    }

    public static boolean isTransient(Throwable error) {
        if (isPermanent(error)) {
            return false;
        }
        for (Throwable current = error; current != null; current = current.getCause()) {
            String name = current.getClass().getSimpleName();
            if (name.contains("Transient")
                    || name.contains("RateLimit")
                    || name.contains("Timeout")
                    || name.contains("IOException")
                    || name.contains("WebClient")
                    || name.contains("ResourceAccess")) {
                return true;
            }
            String message = current.getMessage() == null ? "" : current.getMessage().toLowerCase();
            if (message.contains("timeout")
                    || message.contains("timed out")
                    || message.contains("connection")
                    || message.contains(" 429")
                    || message.contains(" 500")
                    || message.contains(" 502")
                    || message.contains(" 503")
                    || message.contains(" 504")) {
                return true;
            }
        }
        return false;
    }

    /**
     * 面向用户/知识库文档的提示，不包含 key、请求 body 等敏感信息。
     */
    public static String userMessage(Throwable error) {
        if (isPermanent(error)) {
            return "AI 服务不可用：供应商账户欠费或鉴权失败，请联系管理员检查 AI 服务配置。";
        }
        return "AI 服务暂时不可用，请稍后重试。";
    }

    public static BizException unavailable(String action, Throwable error) {
        return new BizException(ErrorCode.SERVICE_UNAVAILABLE,
                action + "失败：" + userMessage(error));
    }
}
