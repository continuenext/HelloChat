package com.hellochat.realtime;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.auth.infrastructure.redis.DeviceSessionRegistry;
import com.hellochat.auth.infrastructure.redis.TokenBlacklist;
import com.hellochat.auth.security.JwtService;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.message.api.dto.MessageResponse;
import com.hellochat.message.api.dto.SendMessageRequest;
import com.hellochat.message.application.MessageService;
import com.hellochat.message.domain.Message;
import io.netty.channel.Channel;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.SimpleChannelInboundHandler;
import io.netty.handler.codec.http.websocketx.CloseWebSocketFrame;
import io.netty.handler.codec.http.websocketx.TextWebSocketFrame;
import io.netty.handler.codec.http.websocketx.WebSocketCloseStatus;
import io.netty.handler.codec.http.websocketx.WebSocketServerProtocolHandler;
import io.netty.handler.timeout.IdleState;
import io.netty.handler.timeout.IdleStateEvent;
import io.netty.util.AttributeKey;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * WebSocket 帧处理：
 * - 握手：/ws?token=<accessToken>，校验 JWT + Redis 黑名单
 * - SEND：持久化消息、回 ACK(PERSISTED)、推送给会话成员
 * - DELIVERED：接收方确认送达，转发给发送方
 * - READ：已读上报，转发给会话其他成员
 * - PING/PONG：应用层心跳
 */
public class WsFrameHandler extends SimpleChannelInboundHandler<TextWebSocketFrame> {

    public static final AttributeKey<Long> USER_ID = AttributeKey.valueOf("hellochat.userId");
    public static final AttributeKey<String> SESSION_ID = AttributeKey.valueOf("hellochat.sessionId");

    private static final Logger log = LoggerFactory.getLogger(WsFrameHandler.class);

    private final JwtService jwtService;
    private final TokenBlacklist tokenBlacklist;
    private final DeviceSessionRegistry deviceSessionRegistry;
    private final MessageService messageService;
    private final WsSessionRegistry registry;
    private final ObjectMapper objectMapper;

    public WsFrameHandler(JwtService jwtService,
                          TokenBlacklist tokenBlacklist,
                          DeviceSessionRegistry deviceSessionRegistry,
                          MessageService messageService,
                          WsSessionRegistry registry,
                          ObjectMapper objectMapper) {
        this.jwtService = jwtService;
        this.tokenBlacklist = tokenBlacklist;
        this.deviceSessionRegistry = deviceSessionRegistry;
        this.messageService = messageService;
        this.registry = registry;
        this.objectMapper = objectMapper;
    }

    @Override
    public void userEventTriggered(ChannelHandlerContext ctx, Object evt) throws Exception {
        if (evt instanceof WebSocketServerProtocolHandler.HandshakeComplete complete) {
            authenticate(ctx, complete.requestUri());
            return;
        }
        if (evt instanceof IdleStateEvent idle && idle.state() == IdleState.READER_IDLE) {
            ctx.close();
            return;
        }
        super.userEventTriggered(ctx, evt);
    }

    private void authenticate(ChannelHandlerContext ctx, String uri) {
        String token = queryParam(uri, "token");
        try {
            if (token == null || token.isBlank()) {
                throw new BizException(ErrorCode.UNAUTHORIZED, "缺少 token");
            }
            JwtService.ParsedToken parsed = jwtService.parseAccess(token);
            if (tokenBlacklist.isBlacklisted(parsed.jti())) {
                throw new BizException(ErrorCode.TOKEN_INVALID, "令牌已失效");
            }
            if (!deviceSessionRegistry.isActive(parsed.sessionId())) {
                throw new BizException(ErrorCode.TOKEN_INVALID, "登录设备已下线");
            }
            ctx.channel().attr(USER_ID).set(parsed.userId());
            ctx.channel().attr(SESSION_ID).set(parsed.sessionId());
            registry.add(parsed.userId(), ctx.channel());

            Map<String, Object> connected = frame("CONNECTED");
            connected.put("userId", parsed.userId());
            connected.put("serverTime", Instant.now().toString());
            send(ctx.channel(), connected);
            log.debug("ws connected: userId={}, channel={}", parsed.userId(), ctx.channel().id().asShortText());
        } catch (Exception ex) {
            sendError(ctx.channel(), null, ErrorCode.UNAUTHORIZED.getCode(), "连接认证失败");
            ctx.close();
        }
    }

    @Override
    protected void channelRead0(ChannelHandlerContext ctx, TextWebSocketFrame frame) {
        Long userId = ctx.channel().attr(USER_ID).get();
        if (userId == null) {
            ctx.close();
            return;
        }

        JsonNode node;
        try {
            node = objectMapper.readTree(frame.text());
        } catch (Exception ex) {
            sendError(ctx.channel(), null, ErrorCode.BAD_REQUEST.getCode(), "帧格式错误");
            return;
        }

        String type = text(node, "type");
        try {
            switch (type == null ? "" : type) {
                case "PING" -> {
                    Map<String, Object> pong = frame("PONG");
                    pong.put("serverTime", Instant.now().toString());
                    send(ctx.channel(), pong);
                }
                case "SEND" -> handleSend(ctx, userId, node);
                case "DELIVERED" -> handleDelivered(ctx, userId, node);
                case "READ" -> handleRead(ctx, userId, node);
                default -> sendError(ctx.channel(), text(node, "clientMsgId"),
                        ErrorCode.BAD_REQUEST.getCode(), "未知帧类型: " + type);
            }
        } catch (BizException ex) {
            sendError(ctx.channel(), text(node, "clientMsgId"),
                    ex.getErrorCode().getCode(), ex.getMessage());
        } catch (Exception ex) {
            log.error("ws frame handling failed, type={}", type, ex);
            sendError(ctx.channel(), text(node, "clientMsgId"),
                    ErrorCode.INTERNAL_ERROR.getCode(), "服务器内部错误");
        }
    }

    private void handleSend(ChannelHandlerContext ctx, Long userId, JsonNode node) {
        Long conversationId = asLong(node, "conversationId");
        String clientMsgId = text(node, "clientMsgId");
        String contentType = text(node, "contentType");
        String content = text(node, "content");
        if (conversationId == null || isBlank(clientMsgId) || isBlank(contentType) || isBlank(content)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "conversationId / clientMsgId / contentType / content 不能为空");
        }
        Long quoteMessageId = asLong(node, "quoteMessageId");
        List<Long> mentions = asLongList(node, "mentions");

        MessageResponse message = messageService.send(userId, conversationId,
                new SendMessageRequest(clientMsgId, contentType, content, quoteMessageId, mentions));

        Map<String, Object> ack = frame("ACK");
        ack.put("clientMsgId", clientMsgId);
        ack.put("serverMsgId", message.id());
        ack.put("conversationId", message.conversationId());
        ack.put("seq", message.seq());
        ack.put("status", "PERSISTED");
        ack.put("extra", message.extra());
        ack.put("createdAt", message.createdAt());
        send(ctx.channel(), ack);
    }

    private void handleDelivered(ChannelHandlerContext ctx, Long userId, JsonNode node) {
        Long conversationId = asLong(node, "conversationId");
        Long serverMsgId = asLong(node, "serverMsgId");
        if (conversationId == null || serverMsgId == null) {
            throw new BizException(ErrorCode.BAD_REQUEST, "conversationId / serverMsgId 不能为空");
        }
        if (!messageService.isMember(conversationId, userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "你不在该会话中");
        }
        Message message = messageService.getMessage(conversationId, serverMsgId);
        if (message == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "消息不存在");
        }

        Map<String, Object> relay = frame("DELIVERED");
        relay.put("conversationId", conversationId);
        relay.put("serverMsgId", serverMsgId);
        relay.put("userId", userId);
        registry.pushToUser(message.getSenderId(), json(relay));
    }

    private void handleRead(ChannelHandlerContext ctx, Long userId, JsonNode node) {
        Long conversationId = asLong(node, "conversationId");
        Long seq = asLong(node, "seq");
        if (conversationId == null || seq == null) {
            throw new BizException(ErrorCode.BAD_REQUEST, "conversationId / seq 不能为空");
        }
        messageService.markRead(userId, conversationId, seq);

        Map<String, Object> relay = frame("READ");
        relay.put("conversationId", conversationId);
        relay.put("userId", userId);
        relay.put("seq", seq);
        String payload = json(relay);
        for (Long memberId : messageService.memberIds(conversationId)) {
            if (!memberId.equals(userId)) {
                registry.pushToUser(memberId, payload);
            }
        }
    }

    @Override
    public void channelInactive(ChannelHandlerContext ctx) throws Exception {
        Long userId = ctx.channel().attr(USER_ID).get();
        if (userId != null) {
            registry.remove(userId, ctx.channel());
            log.debug("ws disconnected: userId={}", userId);
        }
        super.channelInactive(ctx);
    }

    @Override
    public void exceptionCaught(ChannelHandlerContext ctx, Throwable cause) {
        log.debug("ws channel error: {}", cause.getMessage());
        ctx.close();
    }

    private void send(Channel channel, Map<String, Object> payload) {
        channel.writeAndFlush(new TextWebSocketFrame(json(payload)));
    }

    private void sendError(Channel channel, String clientMsgId, int code, String message) {
        Map<String, Object> error = frame("ERROR");
        if (clientMsgId != null) {
            error.put("clientMsgId", clientMsgId);
        }
        error.put("code", code);
        error.put("message", message);
        send(channel, error);
    }

    private String json(Map<String, Object> payload) {
        try {
            return objectMapper.writeValueAsString(payload);
        } catch (Exception ex) {
            throw new IllegalStateException("serialize ws frame failed", ex);
        }
    }

    private Map<String, Object> frame(String type) {
        Map<String, Object> frame = new LinkedHashMap<>();
        frame.put("type", type);
        return frame;
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() ? null : value.asText();
    }

    private static Long asLong(JsonNode node, String field) {
        String value = text(node, field);
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return Long.valueOf(value.trim());
        } catch (NumberFormatException ex) {
            throw new BizException(ErrorCode.BAD_REQUEST, field + " 格式错误");
        }
    }

    private static List<Long> asLongList(JsonNode node, String field) {
        JsonNode value = node.get(field);
        if (value == null || value.isNull()) {
            return List.of();
        }
        if (!value.isArray()) {
            throw new BizException(ErrorCode.BAD_REQUEST, field + " 必须是数组");
        }
        List<Long> result = new ArrayList<>();
        for (JsonNode item : value) {
            String text = item.asText();
            if (text == null || text.isBlank()) {
                continue;
            }
            try {
                result.add(Long.valueOf(text.trim()));
            } catch (NumberFormatException ex) {
                throw new BizException(ErrorCode.BAD_REQUEST, field + " 格式错误");
            }
        }
        return result;
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    private static String queryParam(String uri, String name) {
        if (uri == null) {
            return null;
        }
        int index = uri.indexOf('?');
        if (index < 0 || index == uri.length() - 1) {
            return null;
        }
        String query = uri.substring(index + 1);
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            if (eq <= 0) {
                continue;
            }
            if (name.equals(pair.substring(0, eq))) {
                return URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8);
            }
        }
        return null;
    }
}
