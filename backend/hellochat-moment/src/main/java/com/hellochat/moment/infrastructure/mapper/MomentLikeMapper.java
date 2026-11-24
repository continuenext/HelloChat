package com.hellochat.moment.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.moment.domain.MomentLike;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface MomentLikeMapper extends BaseMapper<MomentLike> {
}
