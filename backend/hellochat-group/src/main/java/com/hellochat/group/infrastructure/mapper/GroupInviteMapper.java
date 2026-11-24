package com.hellochat.group.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.group.domain.GroupInvite;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface GroupInviteMapper extends BaseMapper<GroupInvite> {

    /**
     * 原子占用一次邀请码使用次数，防止并发超用。
     */
    @Update("""
            UPDATE hc_group_invite
            SET used_count = used_count + 1
            WHERE id = #{id}
              AND status = 'ACTIVE'
              AND (expire_at IS NULL OR expire_at > NOW(3))
              AND (max_uses IS NULL OR used_count < max_uses)
            """)
    int consume(@Param("id") Long id);
}
