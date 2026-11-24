package com.hellochat.ai.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.ai.domain.KbChunk;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface KbChunkMapper extends BaseMapper<KbChunk> {
}
