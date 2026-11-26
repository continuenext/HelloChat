package com.hellochat.ai.application;

import com.hellochat.ai.api.dto.AiChatTurn;

import java.util.List;

/**
 * 轻量上下文查询改写：只在用户确实使用指代或省略主语时，把上一轮问题拼进来。
 * 不额外调用大模型，避免每次对话增加一次模型延迟和费用。
 *
 * <p>不能用“问题很短”作为唯一判断：像“蓝海计划的预算上限是多少？”这种独立问题也会很短，
 * 拼上旧话题后会把检索带偏。</p>
 */
public final class QueryRewriter {

    private QueryRewriter() {
    }

    public static String rewrite(String message, List<AiChatTurn> history) {
        if (message == null || message.isBlank()) {
            return message;
        }
        String cleaned = message.trim()
                .replaceFirst("^(请问|请帮我|帮我|麻烦|我想问一下|想问一下)[，,：:\\s]*", "")
                .trim();
        if (cleaned.isEmpty()) {
            cleaned = message.trim();
        }
        if (!isFollowUp(cleaned) || history == null || history.isEmpty()) {
            return cleaned;
        }
        String previous = lastUserMessage(history);
        if (previous == null || previous.equals(cleaned)) {
            return cleaned;
        }
        String combined = previous + " " + cleaned;
        return combined.length() > 500 ? combined.substring(combined.length() - 500) : combined;
    }

    static boolean isFollowUp(String cleaned) {
        boolean anaphora = cleaned.matches(".*(它|这个|那个|这些|那些|上面|刚才|前面|上述|前者|后者|"
                + "该计划|该项目|该文档|此计划|此项目|此文档).*");
        boolean omittedSubject = (cleaned.length() <= 12 && cleaned.startsWith("那"))
                || cleaned.matches("^(所以|然后|还有|为什么|怎么|如何|呢|继续|再详细|详细说说)"
                + "(呢|？|\\?|。)?$")
                || cleaned.matches("^(继续|详细说说|再详细|再说说).*");
        boolean veryShort = cleaned.length() <= 6;
        return anaphora || omittedSubject || veryShort;
    }

    private static String lastUserMessage(List<AiChatTurn> history) {
        for (int i = history.size() - 1; i >= 0; i--) {
            AiChatTurn turn = history.get(i);
            if ("user".equals(turn.role()) && turn.content() != null && !turn.content().isBlank()) {
                return turn.content().trim();
            }
        }
        return null;
    }
}
