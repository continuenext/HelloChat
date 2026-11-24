package com.hellochat.moment.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.moment.domain.MomentReport;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface MomentReportMapper extends BaseMapper<MomentReport> {
}
