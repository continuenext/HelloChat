package com.hellochat.ai.infrastructure;

import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import io.minio.BucketExistsArgs;
import io.minio.GetObjectArgs;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.RemoveObjectArgs;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.ByteArrayInputStream;
import java.io.InputStream;

/**
 * 知识库原始文档存储。对象存储是原文事实来源，pgvector 只是派生索引。
 */
@Component
public class AiDocumentStorage {

    private final MinioClient minioClient;
    private final String bucket;

    public AiDocumentStorage(MinioClient minioClient,
                             @Value("${app.minio.bucket:hellochat-files}") String bucket) {
        this.minioClient = minioClient;
        this.bucket = bucket;
    }

    public void put(String objectKey, byte[] data, String contentType) {
        try {
            ensureBucket();
            minioClient.putObject(PutObjectArgs.builder()
                    .bucket(bucket)
                    .object(objectKey)
                    .stream(new ByteArrayInputStream(data), data.length, -1)
                    .contentType(contentType)
                    .build());
        } catch (Exception ex) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "知识库文件保存失败");
        }
    }

    public byte[] read(String objectKey) {
        try (InputStream input = minioClient.getObject(GetObjectArgs.builder()
                .bucket(bucket)
                .object(objectKey)
                .build())) {
            return input.readAllBytes();
        } catch (Exception ex) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "知识库文件读取失败");
        }
    }

    public void delete(String objectKey) {
        if (objectKey == null || objectKey.isBlank()) {
            return;
        }
        try {
            minioClient.removeObject(RemoveObjectArgs.builder()
                    .bucket(bucket)
                    .object(objectKey)
                    .build());
        } catch (Exception ignored) {
            // 删除原文失败不阻塞文档记录删除，后续可由清理任务处理
        }
    }

    private void ensureBucket() throws Exception {
        boolean exists = minioClient.bucketExists(BucketExistsArgs.builder().bucket(bucket).build());
        if (!exists) {
            minioClient.makeBucket(MakeBucketArgs.builder().bucket(bucket).build());
        }
    }
}
