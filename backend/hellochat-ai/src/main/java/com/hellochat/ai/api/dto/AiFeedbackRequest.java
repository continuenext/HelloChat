package com.hellochat.ai.api.dto;

import jakarta.validation.constraints.Pattern;

/**
 * feedback 传 LIKE / DISLIKE；传 NONE 或空表示取消评价。
 */
public record AiFeedbackRequest(
        @Pattern(regexp = "LIKE|DISLIKE|NONE", message = "feedback 不合法")
        String feedback
) {
}
