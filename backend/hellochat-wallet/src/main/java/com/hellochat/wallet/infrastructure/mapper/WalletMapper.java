package com.hellochat.wallet.infrastructure.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hellochat.wallet.domain.Wallet;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;

@Mapper
public interface WalletMapper extends BaseMapper<Wallet> {

    @Select("SELECT * FROM hc_wallet WHERE user_id = #{userId} FOR UPDATE")
    Wallet selectForUpdate(@Param("userId") Long userId);

    @Update("UPDATE hc_wallet SET balance = balance + #{delta}, version = version + 1, "
            + "updated_at = #{updatedAt} WHERE user_id = #{userId} AND balance + #{delta} >= 0")
    int addBalance(@Param("userId") Long userId,
                   @Param("delta") Long delta,
                   @Param("updatedAt") LocalDateTime updatedAt);
}
