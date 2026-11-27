package com.hellochat.common.api;

import org.springframework.http.HttpStatus;

/**
 * 错误码约定：
 * 10xxx 认证 / 20xxx 用户 / 30xxx 消息 / 40xxx 群 / 50xxx 红包 / 60xxx AI
 */
public enum ErrorCode {

    BAD_REQUEST(40000, "请求参数错误", HttpStatus.BAD_REQUEST),
    UNAUTHORIZED(40100, "未认证或登录已过期", HttpStatus.UNAUTHORIZED),
    TOKEN_INVALID(40101, "无效的令牌", HttpStatus.UNAUTHORIZED),
    TOKEN_EXPIRED(40102, "令牌已过期", HttpStatus.UNAUTHORIZED),
    FORBIDDEN(40300, "没有权限", HttpStatus.FORBIDDEN),
    NOT_FOUND(40400, "资源不存在", HttpStatus.NOT_FOUND),
    METHOD_NOT_ALLOWED(40500, "请求方法不支持", HttpStatus.METHOD_NOT_ALLOWED),
    CONFLICT(40900, "资源冲突", HttpStatus.CONFLICT),
    TOO_MANY_REQUESTS(42900, "请求过于频繁", HttpStatus.TOO_MANY_REQUESTS),
    INTERNAL_ERROR(50000, "服务器内部错误", HttpStatus.INTERNAL_SERVER_ERROR),
    SERVICE_UNAVAILABLE(50300, "服务暂时不可用", HttpStatus.SERVICE_UNAVAILABLE),

    INVALID_CREDENTIALS(10001, "账号或密码错误", HttpStatus.UNAUTHORIZED),
    INVALID_REFRESH_TOKEN(10002, "刷新令牌无效", HttpStatus.UNAUTHORIZED),

    USERNAME_TAKEN(20001, "用户名已被占用", HttpStatus.CONFLICT),
    USER_NOT_FOUND(20002, "用户不存在", HttpStatus.NOT_FOUND);

    private final int code;
    private final String message;
    private final HttpStatus httpStatus;

    ErrorCode(int code, String message, HttpStatus httpStatus) {
        this.code = code;
        this.message = message;
        this.httpStatus = httpStatus;
    }

    public int getCode() {
        return code;
    }

    public String getMessage() {
        return message;
    }

    public HttpStatus getHttpStatus() {
        return httpStatus;
    }
}
