-- 朋友圈评论线程：null 为顶层评论；回复统一挂到顶层评论
ALTER TABLE hc_moment_comment
    ADD COLUMN parent_id BIGINT NULL COMMENT '顶层评论 ID；null 表示顶层评论' AFTER reply_to_user_id,
    ADD KEY idx_moment_parent (moment_id, parent_id);
