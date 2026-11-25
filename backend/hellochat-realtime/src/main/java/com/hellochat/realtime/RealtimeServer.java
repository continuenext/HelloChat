package com.hellochat.realtime;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.auth.infrastructure.redis.DeviceSessionRegistry;
import com.hellochat.auth.infrastructure.redis.TokenBlacklist;
import com.hellochat.auth.security.JwtService;
import com.hellochat.message.application.MessageService;
import io.netty.bootstrap.ServerBootstrap;
import io.netty.channel.Channel;
import io.netty.channel.ChannelInitializer;
import io.netty.channel.ChannelOption;
import io.netty.channel.ChannelPipeline;
import io.netty.channel.EventLoopGroup;
import io.netty.channel.nio.NioEventLoopGroup;
import io.netty.channel.socket.SocketChannel;
import io.netty.channel.socket.nio.NioServerSocketChannel;
import io.netty.handler.codec.http.HttpObjectAggregator;
import io.netty.handler.codec.http.HttpServerCodec;
import io.netty.handler.codec.http.websocketx.WebSocketServerProtocolConfig;
import io.netty.handler.codec.http.websocketx.WebSocketServerProtocolHandler;
import io.netty.handler.timeout.IdleStateHandler;
import io.netty.util.concurrent.DefaultThreadFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.stereotype.Component;

import java.util.concurrent.TimeUnit;

/**
 * 内嵌 Netty WebSocket 服务器（阶段 1 与业务应用同进程，独立端口）。
 * 后续可拆分为独立 realtime 部署单元。
 */
@Component
public class RealtimeServer {

    private static final Logger log = LoggerFactory.getLogger(RealtimeServer.class);

    private final JwtService jwtService;
    private final TokenBlacklist tokenBlacklist;
    private final DeviceSessionRegistry deviceSessionRegistry;
    private final MessageService messageService;
    private final WsSessionRegistry registry;
    private final ObjectMapper objectMapper;

    @Value("${app.realtime.host:127.0.0.1}")
    private String host;
    @Value("${app.realtime.port:8081}")
    private int port;

    private EventLoopGroup bossGroup;
    private EventLoopGroup workerGroup;
    private Channel serverChannel;

    public RealtimeServer(JwtService jwtService,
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

    @EventListener(ApplicationReadyEvent.class)
    public void start() {
        bossGroup = new NioEventLoopGroup(1, new DefaultThreadFactory("hellochat-ws-boss"));
        workerGroup = new NioEventLoopGroup(2, new DefaultThreadFactory("hellochat-ws-worker"));
        try {
            ServerBootstrap bootstrap = new ServerBootstrap();
            bootstrap.group(bossGroup, workerGroup)
                    .channel(NioServerSocketChannel.class)
                    .option(ChannelOption.SO_BACKLOG, 128)
                    .childOption(ChannelOption.TCP_NODELAY, true)
                    .childHandler(new ChannelInitializer<SocketChannel>() {
                        @Override
                        protected void initChannel(SocketChannel channel) {
                            ChannelPipeline pipeline = channel.pipeline();
                            pipeline.addLast(new HttpServerCodec());
                            pipeline.addLast(new HttpObjectAggregator(65536));
                            pipeline.addLast(new IdleStateHandler(90, 0, 0));
                            WebSocketServerProtocolConfig wsConfig = WebSocketServerProtocolConfig.newBuilder()
                                    .websocketPath("/ws")
                                    .checkStartsWith(true)
                                    .allowExtensions(true)
                                    .maxFramePayloadLength(65536)
                                    .build();
                            pipeline.addLast(new WebSocketServerProtocolHandler(wsConfig));
                            pipeline.addLast(new WsFrameHandler(
                                    jwtService, tokenBlacklist, deviceSessionRegistry,
                                    messageService, registry, objectMapper));
                        }
                    });
            serverChannel = bootstrap.bind(host, port).sync().channel();
            log.info("WebSocket server started at ws://{}:{}/ws", host, port);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("WebSocket server start interrupted", ex);
        } catch (Exception ex) {
            throw new IllegalStateException("WebSocket server failed to start on " + host + ":" + port, ex);
        }
    }

    @EventListener(ContextClosedEvent.class)
    public void stop() {
        log.info("Shutting down WebSocket server");
        if (serverChannel != null) {
            serverChannel.close();
        }
        if (bossGroup != null) {
            bossGroup.shutdownGracefully(0, 3, TimeUnit.SECONDS);
        }
        if (workerGroup != null) {
            workerGroup.shutdownGracefully(0, 3, TimeUnit.SECONDS);
        }
    }
}
