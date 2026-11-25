package com.hellochat.user.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.user.api.dto.UpdateProfileRequest;
import com.hellochat.user.domain.User;
import com.hellochat.user.infrastructure.mapper.UserMapper;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * 用户领域服务，供本模块与 auth 模块调用。
 */
@Service
public class UserService {

    private final UserMapper userMapper;

    public UserService(UserMapper userMapper) {
        this.userMapper = userMapper;
    }

    public boolean existsByUsername(String username) {
        return userMapper.selectCount(
                new LambdaQueryWrapper<User>().eq(User::getUsername, username)) > 0;
    }

    public User createUser(String username, String nickname) {
        User user = new User();
        user.setUsername(username);
        user.setNickname(nickname);
        user.setStatus(0);
        user.setPresenceMode("ONLINE");
        userMapper.insert(user);
        return user;
    }

    public User findById(Long id) {
        User user = findByIdOrNull(id);
        if (user == null) {
            throw new BizException(ErrorCode.USER_NOT_FOUND);
        }
        return user;
    }

    public User findByIdOrNull(Long id) {
        return id == null ? null : userMapper.selectById(id);
    }

    public boolean isAdmin(Long id) {
        User user = findByIdOrNull(id);
        return user != null && "ADMIN".equalsIgnoreCase(user.getPlatformRole());
    }

    public void setPlatformRole(String username, String role) {
        User user = findByUsername(username);
        if (user == null || role == null) {
            return;
        }
        if (!"ADMIN".equalsIgnoreCase(role) && !"USER".equalsIgnoreCase(role)) {
            return;
        }
        user.setPlatformRole(role.toUpperCase());
        userMapper.updateById(user);
    }

    public User findByUsername(String username) {
        return userMapper.selectOne(
                new LambdaQueryWrapper<User>().eq(User::getUsername, username));
    }

    /**
     * 按用户名 / 昵称模糊搜索，最多返回 20 个。
     */
    public List<User> search(String keyword) {
        if (keyword == null || keyword.isBlank()) {
            return List.of();
        }
        String kw = keyword.trim();
        return userMapper.selectList(new LambdaQueryWrapper<User>()
                .and(wrapper -> wrapper
                        .like(User::getUsername, kw)
                        .or()
                        .like(User::getNickname, kw))
                .last("LIMIT 20"));
    }

    public User updatePresenceMode(Long id, String mode) {
        String normalized = mode == null ? "" : mode.trim().toUpperCase();
        if (!"ONLINE".equals(normalized) && !"BUSY".equals(normalized)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "在线状态只能是 ONLINE 或 BUSY");
        }
        User user = findById(id);
        user.setPresenceMode(normalized);
        userMapper.updateById(user);
        return user;
    }

    public User updateProfile(Long id, UpdateProfileRequest request) {
        User user = findById(id);
        if (request.nickname() != null) {
            user.setNickname(request.nickname());
        }
        if (request.signature() != null) {
            user.setSignature(request.signature());
        }
        if (request.avatarUrl() != null) {
            user.setAvatarUrl(request.avatarUrl());
        }
        userMapper.updateById(user);
        return user;
    }
}
