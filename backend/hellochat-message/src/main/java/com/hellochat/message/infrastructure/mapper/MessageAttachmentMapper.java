package com.hellochat.message.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.message.domain.MessageAttachment;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface MessageAttachmentMapper extends BaseMapper<MessageAttachment> {

    /**
     * objectKey 可能因为转发出现在多个会话里；只要用户仍在任一相关会话中即可读取。
     */
    @Select("""
            SELECT COUNT(*)
            FROM hc_message_attachment a
            JOIN hc_conversation_member m
              ON m.conversation_id = a.conversation_id
            WHERE a.object_key = #{objectKey}
              AND m.user_id = #{userId}
            """)
    long countAccessible(@Param("userId") Long userId, @Param("objectKey") String objectKey);
}
