package com.hellochat.moment.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.ratelimit.RateLimitService;
import com.hellochat.contact.api.dto.UserSummary;
import com.hellochat.contact.application.ContactService;
import com.hellochat.moment.api.dto.CreateMomentCommentRequest;
import com.hellochat.moment.api.dto.CreateMomentRequest;
import com.hellochat.moment.api.dto.FeedResponse;
import com.hellochat.moment.api.dto.LikeResponse;
import com.hellochat.moment.api.dto.MomentCommentResponse;
import com.hellochat.moment.api.dto.MomentResponse;
import com.hellochat.moment.domain.Moment;
import com.hellochat.moment.domain.MomentComment;
import com.hellochat.moment.domain.MomentLike;
import com.hellochat.moment.infrastructure.mapper.MomentCommentMapper;
import com.hellochat.moment.infrastructure.mapper.MomentLikeMapper;
import com.hellochat.moment.infrastructure.mapper.MomentMapper;
import com.hellochat.user.application.UserService;
import com.hellochat.user.domain.User;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

@Service
public class MomentService {

    private final MomentMapper momentMapper;
    private final MomentLikeMapper likeMapper;
    private final MomentCommentMapper commentMapper;
    private final UserService userService;
    private final ContactService contactService;
    private final ObjectMapper objectMapper;
    private final RateLimitService rateLimitService;

    public MomentService(MomentMapper momentMapper,
                         MomentLikeMapper likeMapper,
                         MomentCommentMapper commentMapper,
                         UserService userService,
                         ContactService contactService,
                         ObjectMapper objectMapper,
                         RateLimitService rateLimitService) {
        this.momentMapper = momentMapper;
        this.likeMapper = likeMapper;
        this.commentMapper = commentMapper;
        this.userService = userService;
        this.contactService = contactService;
        this.objectMapper = objectMapper;
        this.rateLimitService = rateLimitService;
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
            if (image.length() > 512
                    || (!image.startsWith("http://") && !image.startsWith("https://"))) {
                throw new BizException(ErrorCode.BAD_REQUEST, "图片地址不合法");
            }
        }
        String visibility = normalizeVisibility(request.visibility());
        rateLimitService.check("rl:moment_create:" + userId, 60, Duration.ofHours(1));
        LocalDateTime now = LocalDateTime.now();

        Moment moment = new Moment();
        moment.setUserId(userId);
        moment.setContent(content);
        try {
            moment.setImages(objectMapper.writeValueAsString(images));
        } catch (Exception ex) {
            throw new BizException(ErrorCode.BAD_REQUEST, "图片参数错误");
        }
        moment.setVisibility(visibility);
        moment.setDeleted(0);
        moment.setCreatedAt(now);
        moment.setUpdatedAt(now);
        momentMapper.insert(moment);
        return toResponse(moment, userId);
    }

    public FeedResponse feed(Long userId, Long beforeId, int limit) {
        int size = Math.max(1, Math.min(limit, 50));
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
        wrapper.orderByDesc(Moment::getId).last("LIMIT " + size);

        List<Moment> moments = momentMapper.selectList(wrapper);
        List<MomentResponse> responses = moments.stream()
                .map(moment -> toResponse(moment, userId))
                .toList();
        Long nextBeforeId = responses.size() == size
                ? moments.get(moments.size() - 1).getId()
                : null;
        return new FeedResponse(responses, nextBeforeId);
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
    }

    @Transactional
    public LikeResponse toggleLike(Long userId, Long momentId) {
        requireVisible(momentId, userId);
        rateLimitService.check("rl:moment_like:" + userId, 300, Duration.ofHours(1));
        MomentLike existing = likeMapper.selectOne(new LambdaQueryWrapper<MomentLike>()
                .eq(MomentLike::getMomentId, momentId)
                .eq(MomentLike::getUserId, userId));
        boolean liked;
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
            } catch (DuplicateKeyException ignored) {
                // 并发点赞，视为已点赞
            }
            liked = true;
        }
        Long count = likeMapper.selectCount(new LambdaQueryWrapper<MomentLike>()
                .eq(MomentLike::getMomentId, momentId));
        return new LikeResponse(liked, count == null ? 0 : count.intValue());
    }

    @Transactional
    public MomentCommentResponse comment(Long userId, Long momentId, CreateMomentCommentRequest request) {
        requireVisible(momentId, userId);
        rateLimitService.check("rl:moment_comment:" + userId, 120, Duration.ofHours(1));
        String content = request.content() == null ? "" : request.content().trim();
        if (content.isEmpty()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "评论内容不能为空");
        }
        MomentComment comment = new MomentComment();
        comment.setMomentId(momentId);
        comment.setUserId(userId);
        comment.setContent(content);
        comment.setReplyToUserId(request.replyToUserId());
        comment.setCreatedAt(LocalDateTime.now());
        commentMapper.insert(comment);
        return toCommentResponse(comment);
    }

    private MomentResponse toResponse(Moment moment, Long currentUserId) {
        User author = userService.findById(moment.getUserId());
        List<MomentLike> likes = likeMapper.selectList(new LambdaQueryWrapper<MomentLike>()
                .eq(MomentLike::getMomentId, moment.getId())
                .orderByAsc(MomentLike::getCreatedAt));
        List<String> likeUserNames = likes.stream()
                .map(like -> userService.findById(like.getUserId()).getNickname())
                .toList();
        boolean likedByMe = likes.stream()
                .anyMatch(like -> like.getUserId().equals(currentUserId));
        List<MomentComment> comments = commentMapper.selectList(new LambdaQueryWrapper<MomentComment>()
                .eq(MomentComment::getMomentId, moment.getId())
                .orderByAsc(MomentComment::getCreatedAt)
                .last("LIMIT 50"));
        List<MomentCommentResponse> commentResponses = comments.stream()
                .map(this::toCommentResponse)
                .toList();
        return new MomentResponse(
                moment.getId(),
                UserSummary.from(author),
                moment.getContent(),
                parseImages(moment.getImages()),
                moment.getVisibility(),
                moment.getCreatedAt() == null ? null : moment.getCreatedAt().toString(),
                likes.size(),
                likedByMe,
                likeUserNames,
                commentResponses
        );
    }

    private MomentCommentResponse toCommentResponse(MomentComment comment) {
        User user = userService.findById(comment.getUserId());
        return new MomentCommentResponse(
                comment.getId(),
                UserSummary.from(user),
                comment.getContent(),
                comment.getReplyToUserId(),
                comment.getCreatedAt() == null ? null : comment.getCreatedAt().toString()
        );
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

    private String normalizeVisibility(String visibility) {
        String value = visibility == null || visibility.isBlank()
                ? Moment.VISIBILITY_FRIENDS
                : visibility.trim().toUpperCase();
        if (!Moment.VISIBILITY_PUBLIC.equals(value)
                && !Moment.VISIBILITY_FRIENDS.equals(value)
                && !Moment.VISIBILITY_PRIVATE.equals(value)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "visibility 只能是 PUBLIC / FRIENDS / PRIVATE");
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
        if (moment.getUserId().equals(userId)) {
            return moment;
        }
        if (Moment.VISIBILITY_PRIVATE.equals(moment.getVisibility())) {
            throw new BizException(ErrorCode.FORBIDDEN, "无权查看该动态");
        }
        if (contactService.isFriend(userId, moment.getUserId())
                || Moment.VISIBILITY_PUBLIC.equals(moment.getVisibility())) {
            return moment;
        }
        throw new BizException(ErrorCode.FORBIDDEN, "无权查看该动态");
    }
}
