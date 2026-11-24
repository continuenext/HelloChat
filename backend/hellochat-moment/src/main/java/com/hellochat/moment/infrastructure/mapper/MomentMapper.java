package com.hellochat.moment.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.moment.domain.Moment;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface MomentMapper extends BaseMapper<Moment> {
}
