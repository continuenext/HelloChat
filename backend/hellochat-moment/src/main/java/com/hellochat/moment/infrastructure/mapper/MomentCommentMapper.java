package com.hellochat.moment.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.moment.domain.MomentComment;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface MomentCommentMapper extends BaseMapper<MomentComment> {
}
