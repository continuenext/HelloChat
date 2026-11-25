package com.hellochat.ai.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.hellochat.ai.domain.KbFolder;
import com.hellochat.ai.infrastructure.mapper.KbFolderMapper;
import org.springframework.stereotype.Component;

import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 文件夹路径/子树的统一计算。文件夹层级很浅（最多 5 层），
 * 不把路径冗余进文档或向量 metadata，移动/改名都不需要重建索引。
 */
@Component
public class KbFolderPathResolver {

    private final KbFolderMapper folderMapper;

    public KbFolderPathResolver(KbFolderMapper folderMapper) {
        this.folderMapper = folderMapper;
    }

    public Map<Long, KbFolder> folders(Long kbId) {
        List<KbFolder> folders = folderMapper.selectList(new LambdaQueryWrapper<KbFolder>()
                .eq(KbFolder::getKbId, kbId));
        Map<Long, KbFolder> map = new HashMap<>();
        for (KbFolder folder : folders) {
            map.put(folder.getId(), folder);
        }
        return map;
    }

    public String path(Long kbId, Long folderId) {
        if (folderId == null || folderId <= 0) {
            return "";
        }
        Map<Long, KbFolder> byId = folders(kbId);
        return path(byId.get(folderId), byId);
    }

    public String path(KbFolder folder, Map<Long, KbFolder> byId) {
        if (folder == null) {
            return "";
        }
        Deque<String> names = new ArrayDeque<>();
        Set<Long> visited = new HashSet<>();
        KbFolder current = folder;
        while (current != null && visited.add(current.getId())) {
            names.addFirst(current.getName());
            Long parentId = current.getParentId();
            current = parentId == null || parentId <= 0 ? null : byId.get(parentId);
        }
        return String.join(" / ", names);
    }

    /**
     * 选中父目录时自动包含所有后代目录。
     */
    public Set<Long> withDescendants(Long kbId, Collection<Long> folderIds) {
        Set<Long> result = new HashSet<>();
        if (folderIds == null || folderIds.isEmpty()) {
            return result;
        }
        Map<Long, KbFolder> byId = folders(kbId);
        for (Long folderId : folderIds) {
            if (folderId != null && byId.containsKey(folderId)) {
                result.add(folderId);
            }
        }
        boolean changed = true;
        while (changed) {
            changed = false;
            for (KbFolder folder : byId.values()) {
                if (!result.contains(folder.getId()) && result.contains(folder.getParentId())) {
                    result.add(folder.getId());
                    changed = true;
                }
            }
        }
        return result;
    }

    /**
     * 子树的根和全部后代；用于删除前的“目录非空”判断。
     */
    public Set<Long> subtree(Long kbId, Long folderId) {
        Set<Long> result = new HashSet<>();
        result.add(folderId);
        Map<Long, KbFolder> byId = folders(kbId);
        boolean changed = true;
        while (changed) {
            changed = false;
            for (KbFolder folder : byId.values()) {
                if (!result.contains(folder.getId()) && result.contains(folder.getParentId())) {
                    result.add(folder.getId());
                    changed = true;
                }
            }
        }
        return result;
    }

    public int depth(Long kbId, Long folderId) {
        if (folderId == null || folderId <= 0) {
            return 0;
        }
        Map<Long, KbFolder> byId = folders(kbId);
        return depth(byId.get(folderId), byId);
    }

    public int depth(KbFolder folder, Map<Long, KbFolder> byId) {
        if (folder == null) {
            return 0;
        }
        int depth = 0;
        Set<Long> visited = new HashSet<>();
        KbFolder current = folder;
        while (current != null && visited.add(current.getId())) {
            depth++;
            Long next = current.getParentId();
            current = next == null || next <= 0 ? null : byId.get(next);
        }
        return depth;
    }
}
