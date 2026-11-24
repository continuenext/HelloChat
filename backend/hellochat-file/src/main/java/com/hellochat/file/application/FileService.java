package com.hellochat.file.application;

import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.file.api.dto.FileUploadResponse;
import io.minio.BucketExistsArgs;
import io.minio.GetObjectArgs;
import io.minio.MakeBucketArgs;
import io.minio.MinioClient;
import io.minio.PutObjectArgs;
import io.minio.StatObjectArgs;
import io.minio.StatObjectResponse;
import io.minio.errors.ErrorResponseException;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.InputStream;
import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

@Service
public class FileService {

    private static final Logger log = LoggerFactory.getLogger(FileService.class);
    private static final DateTimeFormatter DAY = DateTimeFormatter.BASIC_ISO_DATE;
    private static final Map<String, String> IMAGE_EXTENSIONS = Map.of(
            "image/jpeg", "jpg",
            "image/png", "png",
            "image/webp", "webp",
            "image/gif", "gif"
    );
    private static final Map<String, String> CONTENT_TYPES = Map.of(
            "jpg", "image/jpeg",
            "png", "image/png",
            "webp", "image/webp",
            "gif", "image/gif"
    );

    private final MinioClient minioClient;
    private final RateLimitService rateLimitService;
    private final String bucket;
    private final long maxImageBytes;
    private volatile boolean bucketReady;

    public FileService(MinioClient minioClient,
                       RateLimitService rateLimitService,
                       @Value("${app.minio.bucket:hellochat-files}") String bucket,
                       @Value("${app.minio.max-image-bytes:5242880}") long maxImageBytes) {
        this.minioClient = minioClient;
        this.rateLimitService = rateLimitService;
        this.bucket = bucket;
        this.maxImageBytes = maxImageBytes;
    }

    @PostConstruct
    public void init() {
        try {
            ensureBucket();
        } catch (Exception ex) {
            // MinIO 未就绪时不阻塞应用启动，真正上传时再返回明确错误
            log.warn("MinIO bucket init failed: {}", ex.getMessage());
        }
    }

    public FileUploadResponse upload(Long userId, MultipartFile file, String purpose) {
        if (file == null || file.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "文件不能为空");
        }
        String contentType = normalizeContentType(file.getContentType());
        String extension = IMAGE_EXTENSIONS.get(contentType);
        if (extension == null) {
            throw new BizException(ErrorCode.BAD_REQUEST, "仅支持 JPG / PNG / WEBP / GIF 图片");
        }
        if (file.getSize() > maxImageBytes) {
            throw new BizException(ErrorCode.BAD_REQUEST, "图片不能超过 5MB");
        }
        String prefix = prefixOf(purpose);
        rateLimitService.check("rl:file_upload:" + userId, 60, Duration.ofHours(1));

        String objectKey = prefix + "/" + userId + "/" + LocalDate.now().format(DAY)
                + "/" + UUID.randomUUID().toString().replace("-", "") + "." + extension;
        try (InputStream inputStream = file.getInputStream()) {
            ensureBucket();
            minioClient.putObject(PutObjectArgs.builder()
                    .bucket(bucket)
                    .object(objectKey)
                    .stream(inputStream, file.getSize(), -1)
                    .contentType(contentType)
                    .build());
            return new FileUploadResponse(objectKey, contentUrl(objectKey), contentType, file.getSize());
        } catch (BizException ex) {
            throw ex;
        } catch (Exception ex) {
            log.error("file upload failed: bucket={}, key={}", bucket, objectKey, ex);
            throw new BizException(ErrorCode.INTERNAL_ERROR, "文件服务暂不可用");
        }
    }

    public FileContent content(String objectKey) {
        if (!validObjectKey(objectKey)) {
            throw new BizException(ErrorCode.NOT_FOUND, "文件不存在");
        }
        try {
            StatObjectResponse stat = minioClient.statObject(StatObjectArgs.builder()
                    .bucket(bucket)
                    .object(objectKey)
                    .build());
            try (InputStream inputStream = minioClient.getObject(GetObjectArgs.builder()
                    .bucket(bucket)
                    .object(objectKey)
                    .build())) {
                return new FileContent(inputStream.readAllBytes(),
                        contentTypeOf(objectKey), stat.size());
            }
        } catch (ErrorResponseException ex) {
            if ("NoSuchKey".equals(ex.errorResponse().code())
                    || "NoSuchObject".equals(ex.errorResponse().code())) {
                throw new BizException(ErrorCode.NOT_FOUND, "文件不存在");
            }
            log.warn("file read failed: key={}, error={}", objectKey, ex.getMessage());
            throw new BizException(ErrorCode.INTERNAL_ERROR, "文件服务暂不可用");
        } catch (Exception ex) {
            log.warn("file read failed: key={}, error={}", objectKey, ex.getMessage());
            throw new BizException(ErrorCode.INTERNAL_ERROR, "文件服务暂不可用");
        }
    }

    private String normalizeContentType(String contentType) {
        if (contentType == null) {
            return "";
        }
        return contentType.split(";")[0].trim().toLowerCase(Locale.ROOT);
    }

    private String prefixOf(String purpose) {
        if ("MOMENT_IMAGE".equalsIgnoreCase(purpose)) {
            return "moments";
        }
        if ("AVATAR".equalsIgnoreCase(purpose)) {
            return "avatars";
        }
        throw new BizException(ErrorCode.BAD_REQUEST, "purpose 只能是 MOMENT_IMAGE 或 AVATAR");
    }

    private boolean validObjectKey(String objectKey) {
        if (objectKey == null || objectKey.length() > 512
                || objectKey.startsWith("/") || objectKey.contains("..")
                || objectKey.contains("\\")) {
            return false;
        }
        return objectKey.startsWith("moments/") || objectKey.startsWith("avatars/");
    }

    private String contentTypeOf(String objectKey) {
        int dot = objectKey.lastIndexOf('.');
        String extension = dot < 0 ? "" : objectKey.substring(dot + 1).toLowerCase(Locale.ROOT);
        return CONTENT_TYPES.getOrDefault(extension, "application/octet-stream");
    }

    private String contentUrl(String objectKey) {
        try {
            return "/api/v1/files/content?key=" + URLEncoder.encode(objectKey, StandardCharsets.UTF_8.name());
        } catch (UnsupportedEncodingException ex) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "生成文件地址失败");
        }
    }

    private void ensureBucket() throws Exception {
        if (bucketReady) {
            return;
        }
        synchronized (this) {
            if (bucketReady) {
                return;
            }
            boolean exists = minioClient.bucketExists(
                    BucketExistsArgs.builder().bucket(bucket).build());
            if (!exists) {
                minioClient.makeBucket(MakeBucketArgs.builder().bucket(bucket).build());
            }
            bucketReady = true;
            log.info("MinIO bucket ready: {} (private; downloads go through backend)", bucket);
        }
    }

    public record FileContent(byte[] data, String contentType, long sizeBytes) {
    }
}
