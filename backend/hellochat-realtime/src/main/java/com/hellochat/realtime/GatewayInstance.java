package com.hellochat.realtime;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.util.UUID;

/**
 * 当前 WebSocket 网关实例标识。多实例部署时通过 REALTIME_INSTANCE_ID 指定。
 */
@Component
public class GatewayInstance {

    private static final Logger log = LoggerFactory.getLogger(GatewayInstance.class);

    private final String instanceId;

    public GatewayInstance(@Value("${app.realtime.instance-id:}") String configured) {
        if (configured == null || configured.isBlank()) {
            this.instanceId = "gw-" + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        } else {
            this.instanceId = configured.trim();
        }
        log.info("WebSocket gateway instance id: {}", this.instanceId);
    }

    public String id() {
        return instanceId;
    }
}
