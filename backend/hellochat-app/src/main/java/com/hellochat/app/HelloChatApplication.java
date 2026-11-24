package com.hellochat.app;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.security.servlet.UserDetailsServiceAutoConfiguration;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication(
        scanBasePackages = "com.hellochat",
        exclude = UserDetailsServiceAutoConfiguration.class)
@EnableScheduling
@MapperScan({
        "com.hellochat.user.infrastructure.mapper",
        "com.hellochat.auth.infrastructure.mapper",
        "com.hellochat.contact.infrastructure.mapper",
        "com.hellochat.message.infrastructure.mapper",
        "com.hellochat.group.infrastructure.mapper",
        "com.hellochat.notify.infrastructure.mapper",
        "com.hellochat.outbox.infrastructure.mapper",
        "com.hellochat.wallet.infrastructure.mapper",
        "com.hellochat.redpacket.infrastructure.mapper",
        "com.hellochat.moment.infrastructure.mapper",
        "com.hellochat.ai.infrastructure.mapper"
})
public class HelloChatApplication {

    public static void main(String[] args) {
        SpringApplication.run(HelloChatApplication.class, args);
    }
}
