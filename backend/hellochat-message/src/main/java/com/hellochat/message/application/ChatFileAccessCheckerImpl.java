package com.hellochat.message.application;

import com.hellochat.common.file.ChatFileAccessChecker;
import com.hellochat.message.infrastructure.mapper.MessageAttachmentMapper;
import org.springframework.stereotype.Component;

/**
 * 聊天图片/文件下载鉴权：
 * 1. 上传者可以读取自己刚上传但尚未发送成功的文件；
 * 2. 其他用户必须是至少一条引用该 objectKey 的消息所在会话的成员。
 */
@Component
public class ChatFileAccessCheckerImpl implements ChatFileAccessChecker {

    private final MessageAttachmentMapper attachmentMapper;

    public ChatFileAccessCheckerImpl(MessageAttachmentMapper attachmentMapper) {
        this.attachmentMapper = attachmentMapper;
    }

    @Override
    public boolean canAccess(Long userId, String objectKey) {
        if (userId == null || objectKey == null || objectKey.isBlank()) {
            return false;
        }
        if (objectKey.startsWith("chat/images/" + userId + "/")
                || objectKey.startsWith("chat/files/" + userId + "/")) {
            return true;
        }
        return attachmentMapper.countAccessible(userId, objectKey) > 0;
    }
}
