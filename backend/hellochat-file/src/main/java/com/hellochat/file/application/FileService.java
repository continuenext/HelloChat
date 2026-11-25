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

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Paths;
import java.time.Duration;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Base64;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

@Service
public class FileService {

    private static final Logger log = LoggerFactory.getLogger(FileService.class);
    private static final DateTimeFormatter DAY = DateTimeFormatter.BASIC_ISO_DATE;

    private static final Map<String, String> IMAGE_TYPES = Map.of(
            "image/jpeg", "jpg",
            "image/png", "png",
            "image/webp", "webp",
            "image/gif", "gif"
    );

    private static final Map<String, String> FILE_TYPES = Map.ofEntries(
            Map.entry("application/pdf", "pdf"),
            Map.entry("application/zip", "zip"),
            Map.entry("application/x-zip-compressed", "zip"),
            Map.entry("text/plain", "txt"),
            Map.entry("text/markdown", "md"),
            Map.entry("application/msword", "doc"),
            Map.entry("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"),
            Map.entry("application/vnd.ms-excel", "xls"),
            Map.entry("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"),
            Map.entry("application/vnd.ms-powerpoint", "ppt"),
            Map.entry("application/vnd.openxmlformats-officedocument.presentationml.presentation", "pptx")
    );

    private static final Map<String, String> CONTENT_TYPES = Map.ofEntries(
            Map.entry("jpg", "image/jpeg"),
            Map.entry("png", "image/png"),
            Map.entry("webp", "image/webp"),
            Map.entry("gif", "image/gif"),
            Map.entry("pdf", "application/pdf"),
            Map.entry("zip", "application/zip"),
            Map.entry("txt", "text/plain; charset=utf-8"),
            Map.entry("md", "text/markdown; charset=utf-8"),
            Map.entry("doc", "application/msword"),
            Map.entry("docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
            Map.entry("xls", "application/vnd.ms-excel"),
            Map.entry("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
            Map.entry("ppt", "application/vnd.ms-powerpoint"),
            Map.entry("pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation")
    );

    private final MinioClient minioClient;
    private final RateLimitService rateLimitService;
    private final ImageModerationService imageModerationService;
    private final String bucket;
    private final long maxImageBytes;
    private final long maxFileBytes;
    private volatile boolean bucketReady;

    public FileService(MinioClient minioClient,
                       RateLimitService rateLimitService,
                       ImageModerationService imageModerationService,
                       @Value("${app.minio.bucket:hellochat-files}") String bucket,
                       @Value("${app.minio.max-image-bytes:5242880}") long maxImageBytes,
                       @Value("${app.minio.max-file-bytes:20971520}") long maxFileBytes) {
        this.minioClient = minioClient;
        this.rateLimitService = rateLimitService;
        this.imageModerationService = imageModerationService;
        this.bucket = bucket;
        this.maxImageBytes = maxImageBytes;
        this.maxFileBytes = maxFileBytes;
    }

    @PostConstruct
    public void init() {
        try {
            ensureBucket();
        } catch (Exception ex) {
            log.warn("MinIO bucket init failed: {}", ex.getMessage());
        }
    }

    public FileUploadResponse upload(Long userId, MultipartFile file, String purpose) {
        if (file == null || file.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "文件不能为空");
        }
        UploadSpec spec = specFor(purpose);
        String contentType = normalizeContentType(file.getContentType());
        if (contentType.isEmpty() || "application/octet-stream".equals(contentType)) {
            // 部分系统/浏览器不会为 PNG 等文件提供准确 MIME，按扩展名兜底
            contentType = contentTypeFromFileName(file.getOriginalFilename(), spec);
        }
        String extension = spec.extensions().get(contentType);
        if (extension == null) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    spec.image() ? "仅支持 JPG / PNG / WEBP / GIF 图片" : "不支持该文件类型");
        }
        if (file.getSize() > spec.maxBytes()) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    spec.image() ? "图片不能超过 5MB" : "文件不能超过 20MB");
        }
        rateLimitService.check("rl:file_upload:" + userId, 60, Duration.ofHours(1));

        byte[] moderatedBytes = null;
        if ("MOMENT_IMAGE".equalsIgnoreCase(purpose)) {
            try {
                moderatedBytes = file.getBytes();
            } catch (Exception ex) {
                throw new BizException(ErrorCode.BAD_REQUEST, "读取上传图片失败");
            }
            imageModerationService.check(moderatedBytes, contentType);
        }

        String objectKey = spec.prefix() + "/" + userId + "/" + LocalDate.now().format(DAY)
                + "/" + UUID.randomUUID().toString().replace("-", "") + "." + extension;
        try (InputStream inputStream = moderatedBytes == null
                ? file.getInputStream() : new ByteArrayInputStream(moderatedBytes)) {
            ensureBucket();
            minioClient.putObject(PutObjectArgs.builder()
                    .bucket(bucket)
                    .object(objectKey)
                    .stream(inputStream, file.getSize(), -1)
                    .contentType(contentType)
                    .userMetadata(Map.of("original-filename",
                            encodeFileName(sanitizeFileName(file.getOriginalFilename(), extension))))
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
                boolean attachment = objectKey.startsWith("chat/files/");
                String contentType = attachment
                        ? "application/octet-stream"
                        : contentTypeOf(objectKey);
                String fileName = objectKey.substring(objectKey.lastIndexOf('/') + 1);
                if (attachment) {
                    String original = decodeFileName(stat.userMetadata().get("original-filename"));
                    if (original != null && !original.isBlank()) {
                        fileName = original;
                    }
                }
                return new FileContent(inputStream.readAllBytes(), contentType,
                        stat.size(), attachment, fileName);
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

    private UploadSpec specFor(String purpose) {
        return switch (purpose == null ? "" : purpose.trim().toUpperCase(Locale.ROOT)) {
            case "MOMENT_IMAGE" -> new UploadSpec("moments", IMAGE_TYPES, maxImageBytes, true);
            case "AVATAR" -> new UploadSpec("avatars", IMAGE_TYPES, maxImageBytes, true);
            case "CHAT_IMAGE" -> new UploadSpec("chat/images", IMAGE_TYPES, maxImageBytes, true);
            case "CHAT_FILE" -> new UploadSpec("chat/files", FILE_TYPES, maxFileBytes, false);
            default -> throw new BizException(ErrorCode.BAD_REQUEST,
                    "purpose 只能是 MOMENT_IMAGE / AVATAR / CHAT_IMAGE / CHAT_FILE");
        };
    }

    private String normalizeContentType(String contentType) {
        if (contentType == null) {
            return "";
        }
        return contentType.split(";")[0].trim().toLowerCase(Locale.ROOT);
    }

    private String contentTypeFromFileName(String fileName, UploadSpec spec) {
        if (fileName == null) {
            return "";
        }
        int dot = fileName.lastIndexOf('.');
        if (dot < 0 || dot == fileName.length() - 1) {
            return "";
        }
        String extension = fileName.substring(dot + 1).trim().toLowerCase(Locale.ROOT);
        if ("jpeg".equals(extension)) {
            extension = "jpg";
        }
        for (Map.Entry<String, String> entry : spec.extensions().entrySet()) {
            if (entry.getValue().equals(extension)) {
                return entry.getKey();
            }
        }
        return "";
    }

    private boolean validObjectKey(String objectKey) {
        if (objectKey == null || objectKey.length() > 512
                || objectKey.startsWith("/") || objectKey.contains("..")
                || objectKey.contains("\\")) {
            return false;
        }
        return objectKey.startsWith("moments/")
                || objectKey.startsWith("avatars/")
                || objectKey.startsWith("chat/images/")
                || objectKey.startsWith("chat/files/");
    }

    private String sanitizeFileName(String original, String extension) {
        String name = original == null ? "" : Paths.get(original).getFileName().toString();
        name = name.replaceAll("[\\r\\n\\\"\\\\]", "").trim();
        if (name.isEmpty() || name.length() > 120) {
            name = "file." + extension;
        }
        return name;
    }

    private String encodeFileName(String fileName) {
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString(fileName.getBytes(StandardCharsets.UTF_8));
    }

    private String decodeFileName(String encoded) {
        if (encoded == null || encoded.isBlank()) {
            return null;
        }
        try {
            return new String(Base64.getUrlDecoder().decode(encoded), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException ex) {
            return null;
        }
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

    private record UploadSpec(String prefix, Map<String, String> extensions,
                              long maxBytes, boolean image) {
    }

    public record FileContent(byte[] data, String contentType, long sizeBytes,
                              boolean attachment, String fileName) {
    }
}
