package com.hellochat.group.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.group.domain.GroupJoinRequest;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface GroupJoinRequestMapper extends BaseMapper<GroupJoinRequest> {
}
