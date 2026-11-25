package com.hellochat.file.api;

import com.hellochat.common.api.ApiResponse;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.file.ChatFileAccessChecker;
import com.hellochat.common.security.UserPrincipal;
import com.hellochat.file.api.dto.FileUploadResponse;
import com.hellochat.file.application.FileService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.time.Duration;

@RestController
@RequestMapping("/api/v1/files")
public class FileController {

    private final FileService fileService;
    private final ObjectProvider<ChatFileAccessChecker> chatFileAccessChecker;

    public FileController(FileService fileService,
                          ObjectProvider<ChatFileAccessChecker> chatFileAccessChecker) {
        this.fileService = fileService;
        this.chatFileAccessChecker = chatFileAccessChecker;
    }

    @PostMapping("/upload")
    public ApiResponse<FileUploadResponse> upload(@AuthenticationPrincipal UserPrincipal principal,
                                                  @RequestParam("file") MultipartFile file,
                                                  @RequestParam(value = "purpose", defaultValue = "MOMENT_IMAGE") String purpose) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return ApiResponse.ok(fileService.upload(principal.id(), file, purpose));
    }

    /**
     * 文件内容要求登录；聊天图片/文件还必须能证明当前用户是相关会话成员。
     * 浏览器 &lt;img&gt; / &lt;a&gt; 使用 HttpOnly 媒体 Cookie，API 客户端使用 Bearer Token。
     */
    @GetMapping("/content")
    public ResponseEntity<byte[]> content(@AuthenticationPrincipal UserPrincipal principal,
                                          @RequestParam("key") String key) {
        if (principal == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        if (isChatKey(key)) {
            ChatFileAccessChecker checker = chatFileAccessChecker.getIfAvailable();
            if (checker == null || !checker.canAccess(principal.id(), key)) {
                throw new BizException(ErrorCode.FORBIDDEN, "无权访问该文件");
            }
        }
        FileService.FileContent content = fileService.content(key);
        ResponseEntity.BodyBuilder builder = ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(content.contentType()))
                .contentLength(content.sizeBytes())
                .cacheControl(CacheControl.maxAge(Duration.ofDays(1)).cachePrivate())
                .header("X-Content-Type-Options", "nosniff")
                .header("Content-Security-Policy", "sandbox");
        if (content.attachment()) {
            builder.header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                    .filename(content.fileName(), StandardCharsets.UTF_8)
                    .build().toString());
        }
        return builder.body(content.data());
    }

    private boolean isChatKey(String key) {
        return key != null && (key.startsWith("chat/images/") || key.startsWith("chat/files/"));
    }
}
