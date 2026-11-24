package com.hellochat.ai.application;

import com.hellochat.user.application.UserService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/**
 * 开发/演示环境的初始管理员。生产环境应通过统一权限系统配置，不建议长期依赖用户名列表。
 */
@Component
public class KbAdminBootstrap implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(KbAdminBootstrap.class);

    private final UserService userService;
    private final String adminUsernames;

    public KbAdminBootstrap(UserService userService,
                            @Value("${app.ai.kb.admin-usernames:demo001,zbz}") String adminUsernames) {
        this.userService = userService;
        this.adminUsernames = adminUsernames;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (adminUsernames == null || adminUsernames.isBlank()) {
            return;
        }
        for (String username : adminUsernames.split(",")) {
            String value = username.trim();
            if (!value.isEmpty()) {
                userService.setPlatformRole(value, "ADMIN");
                log.info("KB admin bootstrap: username={}", value);
            }
        }
    }
}
