package com.hellochat.file.infrastructure;

import io.minio.MinioClient;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class MinioConfig {

    @Bean
    public MinioClient minioClient(@Value("${app.minio.endpoint:http://127.0.0.1:9005}") String endpoint,
                                   @Value("${app.minio.access-key:hellochat}") String accessKey,
                                   @Value("${app.minio.secret-key:hellochat123}") String secretKey) {
        return MinioClient.builder()
                .endpoint(endpoint)
                .credentials(accessKey, secretKey)
                .build();
    }
}
