package com.hellochat.ai.domain;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.time.LocalDateTime;

@TableName("hc_ai_kb_folder")
public class KbFolder {

    /**
     * 根目录用 0，而不是 NULL：MySQL 唯一索引对 NULL 不生效，
     * 用 0 才能约束同一知识库根目录下的重名。
     */
    public static final long ROOT_ID = 0L;
    /** 与文件管理器保持一致：知识库 / 科目 / 子类，最多 3 级。 */
    public static final int MAX_DEPTH = 3;

    @TableId(type = IdType.ASSIGN_ID)
    private Long id;
    private Long kbId;
    private Long parentId;
    private String name;
    private Long createdBy;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getKbId() { return kbId; }
    public void setKbId(Long kbId) { this.kbId = kbId; }
    public Long getParentId() { return parentId; }
    public void setParentId(Long parentId) { this.parentId = parentId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public Long getCreatedBy() { return createdBy; }
    public void setCreatedBy(Long createdBy) { this.createdBy = createdBy; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
