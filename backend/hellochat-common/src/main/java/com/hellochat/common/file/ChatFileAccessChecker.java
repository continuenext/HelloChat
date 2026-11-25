package com.hellochat.common.file;

/**
 * 聊天附件归属校验。接口放在 common，避免 file 模块反向依赖 message 模块；
 * 由 message 模块基于附件消息索引实现，应用启动时注入。
 */
public interface ChatFileAccessChecker {

    /**
     * @param userId    当前登录用户
     * @param objectKey MinIO 对象 key（chat/images/... 或 chat/files/...）
     * @return 是否允许读取
     */
    boolean canAccess(Long userId, String objectKey);
}
