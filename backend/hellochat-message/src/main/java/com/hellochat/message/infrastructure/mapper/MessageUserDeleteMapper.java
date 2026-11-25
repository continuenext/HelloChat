package com.hellochat.message.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.message.domain.MessageUserDelete;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface MessageUserDeleteMapper extends BaseMapper<MessageUserDelete> {
}
