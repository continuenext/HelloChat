package com.hellochat.notify.api.dto;

import com.hellochat.notify.domain.Notification;

public record NotificationResponse(
        Long id,
        String type,
        String title,
        String content,
        String payload,
        boolean read,
        String createdAt
) {
    public static NotificationResponse from(Notification notification) {
        return new NotificationResponse(
                notification.getId(),
                notification.getType(),
                notification.getTitle(),
                notification.getContent(),
                notification.getPayload(),
                notification.getReadFlag() != null && notification.getReadFlag() == 1,
                notification.getCreatedAt() == null ? null : notification.getCreatedAt().toString()
        );
    }
}
