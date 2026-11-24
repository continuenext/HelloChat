package com.hellochat.app;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.security.servlet.UserDetailsServiceAutoConfiguration;

@SpringBootApplication(
        scanBasePackages = "com.hellochat",
        exclude = UserDetailsServiceAutoConfiguration.class)
@MapperScan({
        "com.hellochat.user.infrastructure.mapper",
        "com.hellochat.auth.infrastructure.mapper",
        "com.hellochat.contact.infrastructure.mapper",
        "com.hellochat.message.infrastructure.mapper",
        "com.hellochat.group.infrastructure.mapper",
        "com.hellochat.notify.infrastructure.mapper"
})
public class HelloChatApplication {

    public static void main(String[] args) {
        SpringApplication.run(HelloChatApplication.class, args);
    }
}
