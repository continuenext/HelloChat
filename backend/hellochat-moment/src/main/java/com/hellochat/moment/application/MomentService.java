package com.hellochat.moment.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.event.NotificationEvent;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.moderation.ContentModerationService;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.contact.api.dto.UserSummary;
import com.hellochat.contact.application.ContactService;
import com.hellochat.moment.api.dto.CreateMomentCommentRequest;
import com.hellochat.moment.api.dto.CreateMomentRequest;
import com.hellochat.moment.api.dto.FeedResponse;
import com.hellochat.moment.api.dto.LikeResponse;
import com.hellochat.moment.api.dto.MomentCommentResponse;
import com.hellochat.moment.api.dto.MomentReportResponse;
import com.hellochat.moment.api.dto.MomentResponse;
import com.hellochat.moment.api.dto.ReportMomentRequest;
import com.hellochat.moment.domain.Moment;
import com.hellochat.moment.domain.MomentComment;
import com.hellochat.moment.domain.MomentLike;
import com.hellochat.moment.domain.MomentReport;
import com.hellochat.moment.infrastructure.cache.MomentFeedCache;
import com.hellochat.moment.infrastructure.mapper.MomentCommentMapper;
import com.hellochat.moment.infrastructure.mapper.MomentLikeMapper;
import com.hellochat.moment.infrastructure.mapper.MomentMapper;
import com.hellochat.moment.infrastructure.mapper.MomentReportMapper;
import com.hellochat.user.application.UserService;
import com.hellochat.user.domain.User;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

@Service
public class MomentService {

    private final MomentMapper momentMapper;
    private final MomentLikeMapper likeMapper;
    private final MomentCommentMapper commentMapper;
    private final MomentReportMapper reportMapper;
    private final UserService userService;
    private final ContactService contactService;
    private final ObjectMapper objectMapper;
    private final RateLimitService rateLimitService;
    private final ContentModerationService moderationService;
    private final MomentFeedCache feedCache;
    private final ApplicationEventPublisher eventPublisher;

    public MomentService(MomentMapper momentMapper,
                         MomentLikeMapper likeMapper,
                         MomentCommentMapper commentMapper,
                         MomentReportMapper reportMapper,
                         UserService userService,
                         ContactService contactService,
                         ObjectMapper objectMapper,
                         RateLimitService rateLimitService,
                         ContentModerationService moderationService,
                         MomentFeedCache feedCache,
                         ApplicationEventPublisher eventPublisher) {
        this.momentMapper = momentMapper;
        this.likeMapper = likeMapper;
        this.commentMapper = commentMapper;
        this.reportMapper = reportMapper;
        this.userService = userService;
        this.contactService = contactService;
        this.objectMapper = objectMapper;
        this.rateLimitService = rateLimitService;
        this.moderationService = moderationService;
        this.feedCache = feedCache;
        this.eventPublisher = eventPublisher;
    }

    @Transactional
    public MomentResponse create(Long userId, CreateMomentRequest request) {
        String content = request.content() == null ? "" : request.content().trim();
        List<String> images = request.images() == null ? List.of() : request.images().stream()
                .filter(image -> image != null && !image.isBlank())
                .map(String::trim)
                .toList();
        if (content.isEmpty() && images.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "内容和图片不能同时为空");
        }
        if (images.size() > 9) {
            throw new BizException(ErrorCode.BAD_REQUEST, "最多上传 9 张图片");
        }
        for (String image : images) {
            validateMomentImage(userId, image);
        }
        moderationService.check(content);
        String visibility = normalizeVisibility(request.visibility());
        List<Long> visibleUserIds = normalizeVisibleUsers(userId, visibility, request.visibleUserIds());
        rateLimitService.check("rl:moment_create:" + userId, 60, Duration.ofHours(1));
        LocalDateTime now = LocalDateTime.now();

        Moment moment = new Moment();
        moment.setUserId(userId);
        moment.setContent(content);
        try {
            moment.setImages(objectMapper.writeValueAsString(images));
            moment.setVisibleUserIds(visibleUserIds.isEmpty()
                    ? null : objectMapper.writeValueAsString(visibleUserIds));
        } catch (Exception ex) {
            throw new BizException(ErrorCode.BAD_REQUEST, "图片参数错误");
        }
        moment.setVisibility(visibility);
        moment.setDeleted(0);
        moment.setCreatedAt(now);
        moment.setUpdatedAt(now);
        momentMapper.insert(moment);

        Set<Long> audience = Moment.VISIBILITY_PARTIAL.equals(visibility)
                ? new HashSet<>(visibleUserIds) : momentAudience(userId);
        audience.add(userId);
        feedCache.evictUsers(audience);
        if (!Moment.VISIBILITY_PRIVATE.equals(visibility)) {
            String actor = actorName(userId);
            String preview = content.isEmpty() ? "[图片]" : snippet(content);
            for (Long friendId : audience) {
                if (friendId.equals(userId)) {
                    continue;
                }
                eventPublisher.publishEvent(new NotificationEvent(
                        friendId,
                        NotificationEvent.MOMENT_PUBLISHED,
                        "新动态",
                        actor + " 发布了新动态：" + preview,
                        String.valueOf(moment.getId())));
            }
        }
        return toResponse(moment, userId);
    }

    public FeedResponse feed(Long userId, Long beforeId, int limit) {
        int size = Math.max(1, Math.min(limit, 50));
        if (beforeId == null || beforeId <= 0) {
            FeedResponse cached = feedCache.get(userId, size);
            if (cached != null) {
                return cached;
            }
        }
        List<Long> userIds = new ArrayList<>();
        userIds.add(userId);
        userIds.addAll(contactService.friendIds(userId));

        LambdaQueryWrapper<Moment> wrapper = new LambdaQueryWrapper<Moment>()
                .in(Moment::getUserId, userIds)
                .eq(Moment::getDeleted, 0)
                .and(w -> w.ne(Moment::getVisibility, Moment.VISIBILITY_PRIVATE)
                        .or()
                        .eq(Moment::getUserId, userId));
        if (beforeId != null && beforeId > 0) {
            wrapper.lt(Moment::getId, beforeId);
        }
        int fetchSize = Math.min(200, Math.max(size, size * 4));
        wrapper.orderByDesc(Moment::getId).last("LIMIT " + fetchSize);

        List<Moment> moments = momentMapper.selectList(wrapper);
        List<Moment> visibleMoments = moments.stream()
                .filter(moment -> canView(moment, userId))
                .limit(size)
                .toList();
        List<MomentResponse> responses = visibleMoments.stream()
                .map(moment -> toResponse(moment, userId))
                .filter(Objects::nonNull)
                .toList();
        Long nextBeforeId;
        if (visibleMoments.size() >= size) {
            nextBeforeId = visibleMoments.get(visibleMoments.size() - 1).getId();
        } else if (moments.size() == fetchSize) {
            nextBeforeId = moments.get(moments.size() - 1).getId();
        } else {
            nextBeforeId = null;
        }
        FeedResponse result = new FeedResponse(responses, nextBeforeId);
        if (beforeId == null || beforeId <= 0) {
            feedCache.put(userId, result, size);
        }
        return result;
    }

    @Transactional
    public void delete(Long userId, Long momentId) {
        Moment moment = requireMoment(momentId);
        if (!moment.getUserId().equals(userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "只能删除自己的动态");
        }
        moment.setDeleted(1);
        moment.setUpdatedAt(LocalDateTime.now());
        momentMapper.updateById(moment);
        feedCache.evictUsers(momentAudience(userId));
    }

    @Transactional
    public LikeResponse toggleLike(Long userId, Long momentId) {
        Moment moment = requireVisible(momentId, userId);
        rateLimitService.check("rl:moment_like:" + userId, 300, Duration.ofHours(1));
        MomentLike existing = likeMapper.selectOne(new LambdaQueryWrapper<MomentLike>()
                .eq(MomentLike::getMomentId, momentId)
                .eq(MomentLike::getUserId, userId));
        boolean liked;
        boolean newlyLiked = false;
        if (existing != null) {
            likeMapper.deleteById(existing.getId());
            liked = false;
        } else {
            MomentLike like = new MomentLike();
            like.setMomentId(momentId);
            like.setUserId(userId);
            like.setCreatedAt(LocalDateTime.now());
            try {
                likeMapper.insert(like);
                newlyLiked = true;
            } catch (DuplicateKeyException ignored) {
                // 并发点赞，视为已点赞
            }
            liked = true;
        }
        Long count = likeMapper.selectCount(new LambdaQueryWrapper<MomentLike>()
                .eq(MomentLike::getMomentId, momentId));
        if (newlyLiked && !moment.getUserId().equals(userId)) {
            eventPublisher.publishEvent(new NotificationEvent(
                    moment.getUserId(),
                    NotificationEvent.MOMENT_LIKE,
                    "动态被点赞",
                    actorName(userId) + " 赞了你的动态",
                    String.valueOf(momentId)));
        }
        evictFeedFor(moment, userId);
        return new LikeResponse(liked, count == null ? 0 : count.intValue());
    }

    @Transactional
    public MomentCommentResponse comment(Long userId, Long momentId, CreateMomentCommentRequest request) {
        Moment moment = requireVisible(momentId, userId);
        rateLimitService.check("rl:moment_comment:" + userId, 120, Duration.ofHours(1));
        String content = request.content() == null ? "" : request.content().trim();
        if (content.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "评论内容不能为空");
        }
        moderationService.check(content);

        Long parentId = request.parentId();
        Long threadRootId = null;
        Long replyToUserId = null;
        if (parentId != null) {
            MomentComment parent = commentMapper.selectById(parentId);
            if (parent == null || !parent.getMomentId().equals(momentId)) {
                throw new BizException(ErrorCode.BAD_REQUEST, "被回复的评论不存在");
            }
            threadRootId = parent.getParentId() == null ? parent.getId() : parent.getParentId();
            // 被回复人只能是被点击评论的作者，避免伪造通知目标
            if (request.replyToUserId() != null
                    && !request.replyToUserId().equals(parent.getUserId())) {
                throw new BizException(ErrorCode.BAD_REQUEST, "被回复人与被回复评论不一致");
            }
            replyToUserId = parent.getUserId();
        } else if (request.replyToUserId() != null) {
            throw new BizException(ErrorCode.BAD_REQUEST, "回复时必须指定被回复的评论");
        }

        MomentComment comment = new MomentComment();
        comment.setMomentId(momentId);
        comment.setUserId(userId);
        comment.setContent(content);
        comment.setParentId(threadRootId);
        comment.setReplyToUserId(replyToUserId);
        comment.setCreatedAt(LocalDateTime.now());
        commentMapper.insert(comment);

        Set<Long> targets = new HashSet<>();
        if (!moment.getUserId().equals(userId)) {
            targets.add(moment.getUserId());
        }
        if (replyToUserId != null && !replyToUserId.equals(userId)) {
            targets.add(replyToUserId);
        }
        String actor = actorName(userId);
        String replyName = replyToUserId == null ? null : nameOf(replyToUserId);
        String text = replyToUserId == null
                ? actor + " 评论了动态：" + snippet(content)
                : actor + " 回复 " + (replyName == null ? "该用户" : replyName) + "：" + snippet(content);
        for (Long target : targets) {
            eventPublisher.publishEvent(new NotificationEvent(
                    target,
                    NotificationEvent.MOMENT_COMMENT,
                    "动态有新评论",
                    text,
                    String.valueOf(momentId)));
        }
        evictFeedFor(moment, userId);
        return toCommentResponse(comment);
    }

    /**
     * 删除评论或回复：评论作者或动态作者可删除；删除顶层评论时一并删除该线程的回复。
     */
    @Transactional
    public void deleteComment(Long userId, Long momentId, Long commentId) {
        Moment moment = requireMoment(momentId);
        MomentComment comment = commentMapper.selectById(commentId);
        if (comment == null || !comment.getMomentId().equals(momentId)) {
            throw new BizException(ErrorCode.NOT_FOUND, "评论不存在");
        }
        if (!comment.getUserId().equals(userId) && !moment.getUserId().equals(userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "只能删除自己的评论或自己动态下的评论");
        }
        if (comment.getParentId() == null) {
            commentMapper.delete(new LambdaQueryWrapper<MomentComment>()
                    .eq(MomentComment::getMomentId, momentId)
                    .and(wrapper -> wrapper
                            .eq(MomentComment::getId, commentId)
                            .or()
                            .eq(MomentComment::getParentId, commentId)));
        } else {
            commentMapper.deleteById(commentId);
        }
        evictFeedFor(moment, userId);
    }

    @Transactional
    public void report(Long userId, Long momentId, ReportMomentRequest request) {
        Moment moment = requireVisible(momentId, userId);
        if (moment.getUserId().equals(userId)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "不能举报自己的动态");
        }
        String reason = request.reason().trim();
        moderationService.check(reason);
        MomentReport report = new MomentReport();
        report.setMomentId(momentId);
        report.setReporterId(userId);
        report.setReason(reason);
        report.setStatus(0);
        report.setCreatedAt(LocalDateTime.now());
        try {
            reportMapper.insert(report);
        } catch (DuplicateKeyException ex) {
            throw new BizException(ErrorCode.CONFLICT, "你已经举报过该动态");
        }
    }

    /**
     * 朋友圈内容搜索（MySQL LIKE，不依赖 Elasticsearch）。
     */
    public FeedResponse search(Long userId, String keyword, Long beforeId, int limit) {
        String query = keyword == null ? "" : keyword.trim();
        if (query.isEmpty()) {
            return new FeedResponse(List.of(), null);
        }
        if (query.length() > 100) {
            query = query.substring(0, 100);
        }
        int size = Math.max(1, Math.min(limit, 50));
        int fetchSize = Math.min(200, Math.max(size, size * 4));
        List<Long> userIds = new ArrayList<>();
        userIds.add(userId);
        userIds.addAll(contactService.friendIds(userId));
        LambdaQueryWrapper<Moment> wrapper = new LambdaQueryWrapper<Moment>()
                .in(Moment::getUserId, userIds)
                .eq(Moment::getDeleted, 0)
                .like(Moment::getContent, query)
                .and(w -> w.ne(Moment::getVisibility, Moment.VISIBILITY_PRIVATE)
                        .or()
                        .eq(Moment::getUserId, userId));
        if (beforeId != null && beforeId > 0) {
            wrapper.lt(Moment::getId, beforeId);
        }
        wrapper.orderByDesc(Moment::getId).last("LIMIT " + fetchSize);
        List<Moment> moments = momentMapper.selectList(wrapper);
        List<Moment> visible = moments.stream()
                .filter(moment -> canView(moment, userId))
                .limit(size)
                .toList();
        List<MomentResponse> responses = visible.stream()
                .map(moment -> toResponse(moment, userId))
                .filter(Objects::nonNull)
                .toList();
        Long nextBeforeId;
        if (visible.size() >= size) {
            nextBeforeId = visible.get(visible.size() - 1).getId();
        } else if (moments.size() == fetchSize) {
            nextBeforeId = moments.get(moments.size() - 1).getId();
        } else {
            nextBeforeId = null;
        }
        return new FeedResponse(responses, nextBeforeId);
    }

    public List<MomentReportResponse> listReports(Long adminId, int status, int limit) {
        requireAdmin(adminId);
        int size = Math.max(1, Math.min(limit, 100));
        return reportMapper.selectList(new LambdaQueryWrapper<MomentReport>()
                        .eq(MomentReport::getStatus, status)
                        .orderByAsc(MomentReport::getCreatedAt)
                        .last("LIMIT " + size))
                .stream()
                .map(this::toReportResponse)
                .filter(Objects::nonNull)
                .toList();
    }

    @Transactional
    public void handleReport(Long adminId, Long reportId, String action) {
        requireAdmin(adminId);
        String normalized = action == null ? "" : action.trim().toUpperCase();
        if (!"DISMISS".equals(normalized) && !"DELETE".equals(normalized)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "action 只能是 DISMISS 或 DELETE");
        }
        MomentReport report = reportMapper.selectById(reportId);
        if (report == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "举报不存在");
        }
        if (report.getStatus() != null && report.getStatus() != 0) {
            throw new BizException(ErrorCode.CONFLICT, "该举报已处理");
        }
        report.setStatus("DELETE".equals(normalized) ? 2 : 1);
        report.setAction(normalized);
        report.setHandledBy(adminId);
        report.setHandledAt(LocalDateTime.now());
        reportMapper.updateById(report);
        if ("DELETE".equals(normalized)) {
            Moment moment = momentMapper.selectById(report.getMomentId());
            if (moment != null && (moment.getDeleted() == null || moment.getDeleted() == 0)) {
                moment.setDeleted(1);
                moment.setUpdatedAt(LocalDateTime.now());
                momentMapper.updateById(moment);
                feedCache.evictUsers(momentAudience(moment.getUserId()));
            }
        }
    }

    private void requireAdmin(Long userId) {
        if (!userService.isAdmin(userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "需要管理员权限");
        }
    }

    private MomentReportResponse toReportResponse(MomentReport report) {
        User reporter = userService.findByIdOrNull(report.getReporterId());
        Moment moment = momentMapper.selectById(report.getMomentId());
        if (reporter == null || moment == null) {
            return null;
        }
        User author = userService.findByIdOrNull(moment.getUserId());
        if (author == null) {
            return null;
        }
        return new MomentReportResponse(
                report.getId(),
                report.getMomentId(),
                UserSummary.from(reporter),
                UserSummary.from(author),
                report.getReason(),
                moment.getContent(),
                parseImages(moment.getImages()),
                report.getStatus() == null ? 0 : report.getStatus(),
                report.getAction(),
                report.getCreatedAt() == null ? null : report.getCreatedAt().toString(),
                report.getHandledAt() == null ? null : report.getHandledAt().toString());
    }

    private boolean canView(Moment moment, Long userId) {
        if (moment.getUserId().equals(userId)) {
            return true;
        }
        String visibility = normalizeVisibility(moment.getVisibility());
        if (Moment.VISIBILITY_PRIVATE.equals(visibility)) {
            return false;
        }
        if (Moment.VISIBILITY_PUBLIC.equals(visibility)) {
            return true;
        }
        boolean friend = contactService.isFriend(userId, moment.getUserId());
        if (!friend) {
            return false;
        }
        if (Moment.VISIBILITY_FRIENDS.equals(visibility)) {
            return true;
        }
        return Moment.VISIBILITY_PARTIAL.equals(visibility)
                && parseVisibleUserIds(moment.getVisibleUserIds()).contains(userId);
    }

    private List<Long> normalizeVisibleUsers(Long userId, String visibility, List<Long> requested) {
        if (!Moment.VISIBILITY_PARTIAL.equals(visibility)) {
            return List.of();
        }
        List<Long> ids = requested == null ? List.of() : requested.stream()
                .filter(Objects::nonNull)
                .filter(id -> !id.equals(userId))
                .distinct()
                .limit(200)
                .toList();
        if (ids.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "请选择至少一位可见好友");
        }
        for (Long id : ids) {
            if (!contactService.isFriend(userId, id)) {
                throw new BizException(ErrorCode.BAD_REQUEST, "部分可见只能选择好友");
            }
        }
        return ids;
    }

    private List<Long> parseVisibleUserIds(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<List<Long>>() {
            });
        } catch (Exception ex) {
            return List.of();
        }
    }

    private void evictFeedFor(Moment moment, Long actorId) {
        Set<Long> userIds = momentAudience(moment.getUserId());
        userIds.add(actorId);
        feedCache.evictUsers(userIds);
    }

    private Set<Long> momentAudience(Long userId) {
        Set<Long> audience = new HashSet<>(contactService.friendIds(userId));
        audience.add(userId);
        return audience;
    }

    private String nameOf(Long userId) {
        User user = userService.findByIdOrNull(userId);
        return user == null ? null : displayName(user);
    }

    private String actorName(Long userId) {
        String name = nameOf(userId);
        return name == null ? "用户" : name;
    }

    private String snippet(String content) {
        String value = content == null ? "" : content.trim().replaceAll("\\s+", " ");
        return value.length() > 40 ? value.substring(0, 40) + "…" : value;
    }

    private MomentResponse toResponse(Moment moment, Long currentUserId) {
        User author = userService.findByIdOrNull(moment.getUserId());
        if (author == null) {
            // 历史脏数据引用了已不存在的用户，跳过该动态而不是拖垮整个 Feed
            return null;
        }
        List<MomentLike> likes = likeMapper.selectList(new LambdaQueryWrapper<MomentLike>()
                .eq(MomentLike::getMomentId, moment.getId())
                .orderByAsc(MomentLike::getCreatedAt));
        List<String> likeUserNames = likes.stream()
                .map(like -> userService.findByIdOrNull(like.getUserId()))
                .filter(Objects::nonNull)
                .map(this::displayName)
                .toList();
        boolean likedByMe = likes.stream()
                .anyMatch(like -> like.getUserId().equals(currentUserId));
        List<MomentComment> comments = commentMapper.selectList(new LambdaQueryWrapper<MomentComment>()
                .eq(MomentComment::getMomentId, moment.getId())
                .orderByAsc(MomentComment::getCreatedAt)
                .last("LIMIT 50"));
        List<MomentCommentResponse> commentResponses = comments.stream()
                .map(this::toCommentResponse)
                .filter(Objects::nonNull)
                .toList();
        return new MomentResponse(
                moment.getId(),
                UserSummary.from(author),
                moment.getContent(),
                parseImages(moment.getImages()),
                moment.getVisibility(),
                moment.getCreatedAt() == null ? null : moment.getCreatedAt().toString(),
                likeUserNames.size(),
                likedByMe,
                likeUserNames,
                commentResponses
        );
    }

    private MomentCommentResponse toCommentResponse(MomentComment comment) {
        User user = userService.findByIdOrNull(comment.getUserId());
        if (user == null) {
            return null;
        }
        String replyToName = comment.getReplyToUserId() == null
                ? null
                : nameOf(comment.getReplyToUserId());
        return new MomentCommentResponse(
                comment.getId(),
                UserSummary.from(user),
                comment.getContent(),
                comment.getParentId(),
                comment.getReplyToUserId(),
                replyToName,
                comment.getCreatedAt() == null ? null : comment.getCreatedAt().toString()
        );
    }

    private String displayName(User user) {
        return user.getNickname() == null || user.getNickname().isBlank()
                ? user.getUsername()
                : user.getNickname();
    }

    private List<String> parseImages(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<List<String>>() {
            });
        } catch (Exception ex) {
            return List.of();
        }
    }

    private void validateMomentImage(Long userId, String image) {
        if (image == null || image.length() > 512) {
            throw new BizException(ErrorCode.BAD_REQUEST, "图片地址不合法");
        }
        int marker = image.indexOf("key=");
        if (marker < 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "图片请先通过 HelloChat 上传");
        }
        String encoded = image.substring(marker + 4);
        int amp = encoded.indexOf('&');
        if (amp >= 0) {
            encoded = encoded.substring(0, amp);
        }
        String objectKey;
        try {
            objectKey = URLDecoder.decode(encoded, StandardCharsets.UTF_8);
        } catch (Exception ex) {
            throw new BizException(ErrorCode.BAD_REQUEST, "图片地址不合法");
        }
        if (!objectKey.startsWith("moments/" + userId + "/")) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "朋友圈图片必须先通过当前账号上传并通过内容审核");
        }
    }

    private String normalizeVisibility(String visibility) {
        String value = visibility == null || visibility.isBlank()
                ? Moment.VISIBILITY_FRIENDS
                : visibility.trim().toUpperCase();
        if (!Moment.VISIBILITY_PUBLIC.equals(value)
                && !Moment.VISIBILITY_FRIENDS.equals(value)
                && !Moment.VISIBILITY_PRIVATE.equals(value)
                && !Moment.VISIBILITY_PARTIAL.equals(value)) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "visibility 只能是 PUBLIC / FRIENDS / PRIVATE / PARTIAL");
        }
        return value;
    }

    private Moment requireMoment(Long momentId) {
        Moment moment = momentMapper.selectById(momentId);
        if (moment == null || (moment.getDeleted() != null && moment.getDeleted() == 1)) {
            throw new BizException(ErrorCode.NOT_FOUND, "动态不存在");
        }
        return moment;
    }

    private Moment requireVisible(Long momentId, Long userId) {
        Moment moment = requireMoment(momentId);
        if (!canView(moment, userId)) {
            throw new BizException(ErrorCode.FORBIDDEN, "无权查看该动态");
        }
        return moment;
    }
}
