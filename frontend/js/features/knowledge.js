import { $, esc } from '../core/dom.js';
import { formatListTime, formatBytes } from '../core/format.js';
import { showModal, showToast } from '../core/ui.js';

export function createKnowledgeFeature(deps) {
  const {
    render,
    renderMain,
    handleLoadError,
    closeModal,
    isActiveView,
    enterKnowledgeView,
    getMe
  } = deps;

  let kbPollTimer = null;
  let kbCurrent = null;
  let kbDocStatuses = new Map();
  let kbCache = new Map();
  let kbGroups = [];
  let kbFolderTree = [];
  let kbSelectedFolderId = null;
  let kbDocuments = [];
  let personalKbs = [];
  let knowledgeKbId = null;
  let knowledgeLoading = false;
  let knowledgeError = '';

  function stopPolling() {
    if (kbPollTimer) {
      clearTimeout(kbPollTimer);
      kbPollTimer = null;
    }
  }

  function reset() {
    stopPolling();
    kbCurrent = null;
    kbDocStatuses = new Map();
    kbCache = new Map();
    kbGroups = [];
    kbFolderTree = [];
    kbSelectedFolderId = null;
    kbDocuments = [];
    personalKbs = [];
    knowledgeKbId = null;
    knowledgeLoading = false;
    knowledgeError = '';
  }

  const KB_STATUS_LABELS = {
    PENDING: '等待处理',
    PROCESSING: '处理中',
    READY: '可用',
    FAILED: '处理失败'
  };

  function kbStatusTag(status) {
    const label = KB_STATUS_LABELS[status] || status;
    const cls = status === 'READY' ? '' : status === 'FAILED' ? 'red' : 'gray';
    return '<span class="tag ' + cls + '">' + esc(label) + '</span>';
  }

  function kbScopeLabel(kb) {
    if (kb.scope === 'PERSONAL') return '个人';
    if (kb.scope === 'GROUP') return '群 · ' + (kb.groupName || ('#' + kb.groupId));
    return kb.visibility === 'PRIVATE' ? '全局 · 私有' : '全局 · 公开';
  }

  function knowledgeHeaderHtml(kb) {
    return '<header class="chat-head">' +
        '<div class="chat-head-left">' +
          '<button class="icon-btn" data-action="knowledge-back" title="返回 AI 对话">‹</button>' +
          '<div class="who"><div class="who-text"><div class="who-name">我的知识库</div>' +
            '<div class="who-sub">' + esc(kb ? kb.kbName : '') +
              ' · 最多 3 层 · 选目录即可作为 RAG 范围</div></div></div>' +
        '</div>' +
      '</header>';
  }

  function knowledgeDocumentRows(documents, canWrite, selectedFolder) {
    if (!documents.length) {
      return '<div class="empty" style="padding:18px">' +
        (selectedFolder ? '这个文件夹还没有文档' : '还没有文档，上传一个吧') + '</div>';
    }
    return documents.map((document) => {
      const busy = document.status === 'PENDING' || document.status === 'PROCESSING';
      return '<div class="kb-doc-row"><div class="kb-doc-main">' +
          '<div class="kb-doc-title">' + esc(document.title) + ' ' + kbStatusTag(document.status) +
            ' <span class="tag gray">v' + Number(document.version || 1) + '</span></div>' +
          '<div class="kb-doc-sub">' + esc(document.sourceType) + ' · ' +
            esc(formatBytes(document.sizeBytes || 0)) + ' · ' +
            Number(document.chunkCount || 0) + ' 个切片 · ' +
            esc(formatListTime(document.createdAt)) +
            (document.folderPath ? ' · 📁 ' + esc(document.folderPath) : '') + '</div>' +
          (document.errorMessage
            ? '<div class="kb-doc-error">' + esc(document.errorMessage) + '</div>' : '') +
        '</div><div class="kb-doc-actions">' +
          '<button class="btn-soft" data-action="kb-doc-chunks" data-kb="' + kbCurrent.id +
            '" data-doc="' + document.id + '">切片</button>' +
          '<button class="btn-soft" data-action="kb-doc-versions" data-kb="' + kbCurrent.id +
            '" data-doc="' + document.id + '" data-name="' + esc(document.title) + '">版本</button>' +
          (canWrite
            ? '<button class="btn-soft" data-action="kb-doc-move" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '" data-name="' + esc(document.title) + '">移动</button>' +
              '<button class="btn-soft" data-action="kb-doc-reindex" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '"' + (busy ? ' disabled' : '') + '>重建索引</button>' +
              '<button class="btn-soft danger" data-action="kb-doc-delete" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '">删除</button>' : '') +
        '</div></div>';
    }).join('');
  }

  function knowledgeFolderPanel(documents, canWrite, selectedFolder) {
    return '<aside class="kb-folder-tree">' +
        '<div class="kb-folder-tree-head"><span>文件夹</span>' +
          (canWrite ? '<button type="button" class="kb-folder-add" data-action="kb-folder-create" ' +
            'title="新建文件夹">＋</button>' : '') +
        '</div>' +
        '<button type="button" class="kb-folder-row kb-folder-root' +
          (selectedFolder ? '' : ' active') + '" data-action="kb-folder-open" data-folder="">' +
          '<span class="kb-folder-icon">📚</span><span class="kb-folder-name">全部资料</span>' +
          '<span class="kb-folder-count">' + documents.length + '</span></button>' +
        kbFolderTreeHtml(kbFolderTree, 0) +
        (selectedFolder && canWrite
          ? '<div class="kb-folder-tree-actions">' +
              '<button type="button" class="btn-soft" data-action="kb-folder-rename" ' +
                'data-folder="' + selectedFolder.id + '" data-name="' + esc(selectedFolder.name) + '">重命名</button>' +
              '<button type="button" class="btn-soft danger" data-action="kb-folder-delete" ' +
                'data-folder="' + selectedFolder.id + '" data-name="' + esc(selectedFolder.name) + '">删除</button>' +
            '</div>' : '') +
      '</aside>';
  }

  function knowledgeViewHtml() {
    if (knowledgeLoading) {
      return '<div class="knowledge-view">' + knowledgeHeaderHtml(null) +
        '<div class="knowledge-loading"><span class="kb-spinner"></span>正在加载知识库…</div></div>';
    }
    if (knowledgeError) {
      return '<div class="knowledge-view">' + knowledgeHeaderHtml(null) +
        '<div class="knowledge-loading">' + esc(knowledgeError) +
        ' <button class="btn-soft" data-action="open-knowledge">重试</button></div></div>';
    }
    const kb = personalKbs.find((item) => String(item.kbId) === String(knowledgeKbId))
      || personalKbs[0];
    if (!kb) {
      return '<div class="knowledge-view">' + knowledgeHeaderHtml(null) +
        '<div class="knowledge-loading">还没有个人知识库</div></div>';
    }
    if (!kbCurrent || String(kbCurrent.id) !== String(kb.kbId)) {
      kbCurrent = {
        id: String(kb.kbId), name: kb.kbName, scope: 'PERSONAL',
        canWrite: true, canManage: true
      };
    }
    const documents = kbDocuments || [];
    const canWrite = true;
    const selectedFolder = kbSelectedFolderId
      ? findKbFolder(kbFolderTree, kbSelectedFolderId) : null;
    const selectedPath = selectedFolder ? selectedFolder.path : '';
    const subtreeIds = selectedFolder
      ? kbFolderSubtreeIds(kbFolderTree, kbSelectedFolderId) : null;
    const visibleDocuments = selectedFolder
      ? documents.filter((document) => document.folderId != null
          && subtreeIds.has(String(document.folderId)))
      : documents;
    const busy = documents.some((document) =>
      document.status === 'PENDING' || document.status === 'PROCESSING');
    const kbSelect = personalKbs.length > 1
      ? '<select id="knowledgeKbSelect" class="knowledge-kb-select">' +
          personalKbs.map((item) => '<option value="' + item.kbId + '"' +
            (String(item.kbId) === String(kb.kbId) ? ' selected' : '') + '>' +
            esc(item.kbName) + '</option>').join('') +
        '</select>'
      : '';
    const uploadFolderLabel = selectedFolder
      ? '上传到：' + (selectedPath || selectedFolder.name)
      : '上传到：根目录';
    const mainPanel =
      '<section class="kb-folder-main">' +
        '<form id="kbUploadForm" data-kb="' + kbCurrent.id + '" data-folder="' +
          (selectedFolder ? selectedFolder.id : '') + '" class="kb-upload-form">' +
          '<div class="kb-upload-folder">' + esc(uploadFolderLabel) + '</div>' +
          '<div class="field-row">' +
            '<div class="field"><label>选择文档</label>' +
              '<input id="kbFileInput" name="file" type="file" accept=".pdf,.docx,.md,.txt" required></div>' +
            '<div class="field"><label>标题（可选）</label>' +
              '<input name="title" maxlength="200" placeholder="默认使用文件名"></div>' +
          '</div>' +
          '<div class="modal-actions"><button class="btn-primary" type="submit">上传到当前目录</button></div>' +
        '</form>' +
        (busy ? '<div class="kb-busy-banner"><span class="kb-spinner"></span>' +
          '文档正在后台解析和生成向量，页面会自动刷新；状态变为「可用」后即可检索。</div>' : '') +
        '<div id="kbDocList" class="kb-doc-list">' +
          knowledgeDocumentRows(visibleDocuments, canWrite, selectedFolder) + '</div>' +
        '<form id="kbSearchForm" data-kb="' + kbCurrent.id + '" class="kb-search-form">' +
          '<div class="kb-search-row"><input name="query" maxlength="2000" placeholder="测试检索当前知识库">' +
          '<button class="btn-soft" type="submit">检索测试</button></div>' +
          '<div id="kbSearchResults" class="kb-search-results"></div>' +
        '</form>' +
      '</section>';
    if (busy) scheduleKbPoll();
    return '<div class="knowledge-view">' + knowledgeHeaderHtml(kb) +
      '<div class="knowledge-scroll">' +
        '<div class="knowledge-toolbar">' + kbSelect +
          '<span class="kb-folder-path">' + esc(selectedPath || '全部资料') + '</span>' +
          '<button class="btn-soft" type="button" data-action="kb-folder-create">＋ 新建文件夹</button>' +
        '</div>' +
        '<div class="kb-folder-layout">' +
          knowledgeFolderPanel(documents, canWrite, selectedFolder) + mainPanel +
        '</div>' +
      '</div></div>';
  }

  async function openKnowledgeView() {
    enterKnowledgeView();
    knowledgeLoading = true;
    knowledgeError = '';
    render();
    try {
      const kbs = await window.HCApi.request('/ai/my-knowledge');
      personalKbs = kbs || [];
      if (!personalKbs.length) {
        knowledgeLoading = false;
        knowledgeError = '没有可用的个人知识库';
        render();
        return;
      }
      const kb = personalKbs.find((item) => String(item.kbId) === String(knowledgeKbId))
        || personalKbs[0];
      knowledgeKbId = String(kb.kbId);
      kbCurrent = {
        id: String(kb.kbId), name: kb.kbName, scope: 'PERSONAL',
        canWrite: true, canManage: true
      };
      kbFolderTree = kb.folders || [];
      kbSelectedFolderId = null;
      const documents = await window.HCApi.request('/ai/kbs/' + kb.kbId + '/documents');
      kbDocuments = documents || [];
      knowledgeLoading = false;
      render();
    } catch (e) {
      knowledgeLoading = false;
      knowledgeError = e.message || '知识库加载失败';
      render();
    }
  }

  async function loadKnowledgeKb(kbId) {
    const kbs = await window.HCApi.request('/ai/my-knowledge');
    personalKbs = kbs || [];
    const kb = personalKbs.find((item) => String(item.kbId) === String(kbId))
      || personalKbs[0];
    if (!kb) {
      throw new Error('知识库不存在');
    }
    const sameKb = String(kbId) === String(knowledgeKbId);
    knowledgeKbId = String(kb.kbId);
    kbCurrent = {
      id: String(kb.kbId), name: kb.kbName, scope: 'PERSONAL',
      canWrite: true, canManage: true
    };
    kbFolderTree = kb.folders || [];
    if (!sameKb || (kbSelectedFolderId
        && !findKbFolder(kbFolderTree, kbSelectedFolderId))) {
      kbSelectedFolderId = null;
    }
    const documents = await window.HCApi.request('/ai/kbs/' + kb.kbId + '/documents');
    kbDocuments = documents || [];
    if (isActiveView()) renderMain();
  }

  async function refreshKbPage(kbId) {
    if (isActiveView()) {
      await loadKnowledgeKb(kbId);
    } else {
      await openKbDetail(kbId, kbCurrent ? kbCurrent.name : '知识库');
    }
  }

  async function openKbManager() {
    if (kbPollTimer) {
      clearTimeout(kbPollTimer);
      kbPollTimer = null;
    }
    kbCurrent = null;
    kbDocStatuses = new Map();
    try {
      const [bases, groups] = await Promise.all([
        window.HCApi.request('/ai/kbs'),
        window.HCApi.request('/groups').catch(() => [])
      ]);
      kbGroups = groups || [];
      kbCache = new Map((bases || []).map((kb) => [String(kb.id), kb]));
      const allBases = bases || [];
      const visibleBases = getMe().role === 'ADMIN'
        ? allBases : allBases.filter((kb) => kb.scope !== 'PERSONAL');
      const rows = visibleBases.length
        ? visibleBases.map((kb) =>
            '<div class="kb-row"><div class="kb-row-main">' +
              '<div class="kb-row-title">' + esc(kb.name) + '</div>' +
              '<div class="kb-row-sub">' + esc(kb.description || '暂无描述') +
                ' · ' + Number(kb.documentCount || 0) + ' 个文档</div></div>' +
              '<div class="kb-row-actions">' +
                '<span class="tag ' + (kb.scope === 'PERSONAL' ? 'gray' : '') + '">' +
                  esc(kbScopeLabel(kb)) + '</span>' +
                '<button class="btn-soft" data-action="open-kb" data-kb="' + kb.id +
                  '" data-name="' + esc(kb.name) + '">' + (kb.canManage ? '管理' : '查看') + '</button>' +
                (kb.canManage
                  ? '<button class="btn-soft danger" data-action="delete-kb" data-kb="' + kb.id +
                    '" data-name="' + esc(kb.name) + '">删除</button>' : '') +
              '</div></div>').join('')
        : '<div class="empty" style="padding:18px">还没有知识库，先创建一个吧</div>';
      const isAdmin = getMe().role === 'ADMIN';
      const managedGroups = kbGroups.filter((group) =>
        group.myRole === 'OWNER' || group.myRole === 'ADMIN');
      const groupOptions = managedGroups.length
        ? '<option value="">选择群（群知识库必选）</option>' + managedGroups.map((group) =>
            '<option value="' + group.id + '">' + esc(group.name) + '</option>').join('')
        : '<option value="">暂无可管理的群</option>';
      const scopeOptions = (isAdmin ? '<option value="GLOBAL">全局知识库</option>' : '') +
        '<option value="GROUP"' + (isAdmin ? '' : ' selected') + '>群知识库</option>';
      showModal(
        '<h3>知识库管理</h3>' +
        '<form id="kbCreateForm" class="kb-create-form">' +
          '<div class="field"><label>知识库名称</label>' +
            '<input name="name" maxlength="64" placeholder="例如：产品手册" required></div>' +
          '<div class="field"><label>描述</label>' +
            '<input name="description" maxlength="512" placeholder="这个知识库包含什么内容"></div>' +
          '<div class="field"><label>类型</label><select name="scope">' + scopeOptions + '</select></div>' +
          '<div class="field"><label>所属群（群知识库必选）</label><select name="groupId">' +
            groupOptions + '</select></div>' +
          '<div class="field"><label>全局库可见性（仅管理员）</label><select name="visibility">' +
            '<option value="PUBLIC">公开：所有用户可检索</option>' +
            '<option value="PRIVATE">私有：仅授权用户可检索</option></select></div>' +
          '<div class="modal-actions">' +
            (isAdmin ? '<button class="btn-soft" type="button" data-action="open-kb-usage">AI 用量</button>' : '') +
            '<button class="btn-soft" type="button" data-action="modal-close">关闭</button>' +
            '<button class="btn-primary" type="submit">创建知识库</button></div>' +
        '</form>' +
        '<div class="kb-list">' + rows + '</div>'
      );
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function createKnowledgeBase(form) {
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    if (!name) {
      showToast('请填写知识库名称');
      return;
    }
    const scope = String(data.get('scope') || 'PERSONAL');
    const groupId = String(data.get('groupId') || '');
    if (scope === 'GROUP' && !groupId) {
      showToast('群知识库需要选择所属群');
      return;
    }
    try {
      await window.HCApi.request('/ai/kbs', {
        method: 'POST',
        body: {
          name,
          description: String(data.get('description') || '').trim(),
          visibility: String(data.get('visibility') || 'PUBLIC'),
          scope,
          groupId: scope === 'GROUP' ? groupId : null
        }
      });
      showToast('知识库已创建');
      await openKbManager();
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteKnowledgeBase(kbId, name) {
    if (!confirm('删除知识库「' + (name || '') + '」及其全部文档和向量？')) return;
    try {
      await window.HCApi.request('/ai/kbs/' + kbId, { method: 'DELETE' });
      showToast('知识库已删除');
      await openKbManager();
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openKbDetail(kbId, name) {
    const cached = kbCache.get(String(kbId));
    kbCurrent = Object.assign({
      id: String(kbId), name: name || '知识库', canWrite: false, canManage: false
    }, cached || {});
    kbCurrent.id = String(kbId);
    if (!cached) {
      try {
        const bases = await window.HCApi.request('/ai/kbs');
        kbCache = new Map((bases || []).map((kb) => [String(kb.id), kb]));
        const kb = kbCache.get(String(kbId));
        if (kb) kbCurrent = Object.assign(kbCurrent, kb);
      } catch (e) {
        // 没有缓存时仍允许查看公开文档
      }
    }
    try {
      const [documents, folders] = await Promise.all([
        window.HCApi.request('/ai/kbs/' + kbId + '/documents'),
        window.HCApi.request('/ai/kbs/' + kbId + '/folders').catch(() => [])
      ]);
      kbFolderTree = folders || [];
      kbDocuments = documents || [];
      if (kbSelectedFolderId && !findKbFolder(kbFolderTree, kbSelectedFolderId)) {
        kbSelectedFolderId = null;
      }
      renderKbDetail(kbDocuments);
    } catch (e) {
      handleLoadError(e);
    }
  }

  function findKbFolder(folders, folderId) {
    for (const folder of folders || []) {
      if (String(folder.id) === String(folderId)) return folder;
      const found = findKbFolder(folder.children || [], folderId);
      if (found) return found;
    }
    return null;
  }

  function kbFolderSubtreeIds(folders, folderId) {
    const target = findKbFolder(folders, folderId);
    if (!target) return new Set();
    const ids = new Set();
    const walk = (node) => {
      ids.add(String(node.id));
      (node.children || []).forEach(walk);
    };
    walk(target);
    return ids;
  }

  function kbFolderTreeHtml(folders, depth) {
    return (folders || []).map((folder) => {
      const active = String(kbSelectedFolderId || '') === String(folder.id);
      return '<div class="kb-folder-node">' +
        '<button type="button" class="kb-folder-row' + (active ? ' active' : '') + '" ' +
          'data-action="kb-folder-open" data-folder="' + folder.id + '" ' +
          'style="padding-left:' + (10 + depth * 14) + 'px">' +
          '<span class="kb-folder-icon">' + ((folder.children || []).length ? '▾' : '📁') + '</span>' +
          '<span class="kb-folder-name">' + esc(folder.name) + '</span>' +
          '<span class="kb-folder-count">' + Number(folder.documentCount || 0) + '</span>' +
        '</button>' +
        kbFolderTreeHtml(folder.children || [], depth + 1) +
      '</div>';
    }).join('');
  }

  function renderKbDetail(documents) {
    if (!kbCurrent || !$('#modalRoot') || $('#modalRoot').classList.contains('hidden')) return;
    documents.forEach((document) => {
      const id = String(document.id);
      const previous = kbDocStatuses.get(id);
      if ((previous === 'PENDING' || previous === 'PROCESSING') && document.status === 'READY') {
        showToast('「' + document.title + '」入库完成，可以检索了');
      } else if ((previous === 'PENDING' || previous === 'PROCESSING')
          && document.status === 'FAILED') {
        showToast('「' + document.title + '」入库失败：' + (document.errorMessage || '请查看详情'));
      }
      kbDocStatuses.set(id, document.status);
    });
    const canWrite = Boolean(kbCurrent.canWrite);
    const selectedFolder = kbSelectedFolderId
      ? findKbFolder(kbFolderTree, kbSelectedFolderId) : null;
    const selectedPath = selectedFolder ? selectedFolder.path : '';
    const subtreeIds = selectedFolder
      ? kbFolderSubtreeIds(kbFolderTree, kbSelectedFolderId) : null;
    const visibleDocuments = selectedFolder
      ? documents.filter((document) => document.folderId != null
          && subtreeIds.has(String(document.folderId)))
      : documents;
    const rows = visibleDocuments.length
      ? visibleDocuments.map((document) => {
          const busy = document.status === 'PENDING' || document.status === 'PROCESSING';
          return '<div class="kb-doc-row"><div class="kb-doc-main">' +
            '<div class="kb-doc-title">' + esc(document.title) + ' ' + kbStatusTag(document.status) +
              ' <span class="tag gray">v' + Number(document.version || 1) + '</span></div>' +
            '<div class="kb-doc-sub">' + esc(document.sourceType) + ' · ' +
              esc(formatBytes(document.sizeBytes || 0)) + ' · ' +
              Number(document.chunkCount || 0) + ' 个切片 · ' +
              esc(formatListTime(document.createdAt)) +
              (document.folderPath ? ' · 📁 ' + esc(document.folderPath) : '') + '</div>' +
            (document.errorMessage
              ? '<div class="kb-doc-error">' + esc(document.errorMessage) + '</div>' : '') +
            '</div><div class="kb-doc-actions">' +
              '<button class="btn-soft" data-action="kb-doc-chunks" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '">切片</button>' +
              '<button class="btn-soft" data-action="kb-doc-versions" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '" data-name="' + esc(document.title) + '">版本</button>' +
              (canWrite ? '<button class="btn-soft" data-action="kb-doc-move" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '" data-name="' + esc(document.title) + '">移动</button>' +
                '<button class="btn-soft" data-action="kb-doc-reindex" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '"' + (busy ? ' disabled' : '') + '>重建索引</button>' +
                '<button class="btn-soft danger" data-action="kb-doc-delete" data-kb="' + kbCurrent.id +
                '" data-doc="' + document.id + '">删除</button>' : '') +
            '</div></div>';
        }).join('')
      : '<div class="empty" style="padding:18px">' +
          (selectedFolder ? '这个文件夹还没有文档' : '还没有文档，上传一个吧') + '</div>';
    const busy = documents.some((document) =>
      document.status === 'PENDING' || document.status === 'PROCESSING');
    const treeHtml = kbFolderTreeHtml(kbFolderTree, 0);
    const folderPanel =
      '<aside class="kb-folder-tree">' +
        '<div class="kb-folder-tree-head"><span>文件夹</span>' +
          (canWrite
            ? '<button type="button" class="kb-folder-add" data-action="kb-folder-create" ' +
              'title="新建文件夹">＋</button>' : '') +
        '</div>' +
        '<button type="button" class="kb-folder-row kb-folder-root' +
          (selectedFolder ? '' : ' active') + '" data-action="kb-folder-open" data-folder="">' +
          '<span class="kb-folder-icon">📚</span><span class="kb-folder-name">全部文档</span>' +
          '<span class="kb-folder-count">' + documents.length + '</span></button>' +
        treeHtml +
        (selectedFolder && canWrite
          ? '<div class="kb-folder-tree-actions">' +
              '<button type="button" class="btn-soft" data-action="kb-folder-rename" ' +
                'data-folder="' + selectedFolder.id + '" data-name="' + esc(selectedFolder.name) + '">重命名</button>' +
              '<button type="button" class="btn-soft danger" data-action="kb-folder-delete" ' +
                'data-folder="' + selectedFolder.id + '" data-name="' + esc(selectedFolder.name) + '">删除</button>' +
            '</div>' : '') +
      '</aside>';
    const uploadFolderLabel = selectedFolder
      ? '上传到：' + (selectedPath || selectedFolder.name)
      : '上传到：根目录';
    const mainPanel =
      '<section class="kb-folder-main">' +
        (canWrite
          ? '<form id="kbUploadForm" data-kb="' + kbCurrent.id + '" data-folder="' +
              (selectedFolder ? selectedFolder.id : '') + '" class="kb-upload-form">' +
              '<div class="kb-upload-folder">' + esc(uploadFolderLabel) + '</div>' +
              '<div class="field"><label>选择文档</label>' +
                '<input id="kbFileInput" name="file" type="file" accept=".pdf,.docx,.md,.txt" required></div>' +
              '<div class="field"><label>文档标题（可选）</label>' +
                '<input name="title" maxlength="200" placeholder="不填则使用文件名"></div>' +
              '<div class="modal-actions"><button class="btn-primary" type="submit">上传并入库</button></div>' +
            '</form>'
          : '<div class="kb-hint" style="margin-bottom:10px">你对该知识库只有检索权限。</div>') +
        (busy ? '<div class="kb-busy-banner"><span class="kb-spinner"></span>' +
          '文档正在后台解析和生成向量，页面会自动刷新；状态变为「可用」后即可检索。</div>' : '') +
        '<div id="kbDocList" class="kb-doc-list">' + rows + '</div>' +
        '<form id="kbSearchForm" data-kb="' + kbCurrent.id + '" class="kb-search-form">' +
          '<div class="kb-search-row"><input name="query" maxlength="2000" placeholder="测试检索这个知识库">' +
          '<button class="btn-soft" type="submit">检索测试</button></div>' +
          '<div id="kbSearchResults" class="kb-search-results"></div>' +
        '</form>' +
      '</section>';
    showModal(
      '<h3>知识库 · ' + esc(kbCurrent.name) + '</h3>' +
      '<div class="kb-toolbar">' +
        '<button class="btn-soft" type="button" data-action="open-kb-manager">返回列表</button>' +
        '<span class="tag ' + (kbCurrent.scope === 'PERSONAL' ? 'gray' : '') + '">' +
          esc(kbScopeLabel(kbCurrent)) + '</span>' +
        (selectedFolder
          ? '<span class="kb-folder-path">' + esc(selectedPath || selectedFolder.name) + '</span>' : '') +
        (kbCurrent.canManage
          ? '<button class="btn-soft" type="button" data-action="open-kb-acl" data-kb="' + kbCurrent.id +
            '" data-name="' + esc(kbCurrent.name) + '">成员权限</button>' : '') +
        '<span class="kb-hint">支持 PDF / DOCX / MD / TXT（扫描版 PDF 自动 OCR），单文件不超过 20MB</span>' +
      '</div>' +
      '<div class="kb-folder-layout">' + folderPanel + mainPanel + '</div>' +
      '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">关闭</button></div>'
    );
    if (busy) scheduleKbPoll();
  }

  function scheduleKbPoll() {
    if (kbPollTimer) clearTimeout(kbPollTimer);
    kbPollTimer = setTimeout(async () => {
      kbPollTimer = null;
      if (!kbCurrent || !$('#kbDocList')) return;
      try {
        const documents = await window.HCApi.request('/ai/kbs/' + kbCurrent.id + '/documents');
        kbDocuments = documents || [];
        if (isActiveView()) {
          renderMain();
        } else {
          renderKbDetail(kbDocuments);
        }
      } catch (e) {
        // 轮询失败保持当前页面，下一次操作再重试
      }
    }, 2500);
  }

  function openKbFolder(folderId) {
    kbSelectedFolderId = folderId ? String(folderId) : null;
    if (isActiveView()) {
      renderMain();
    } else {
      renderKbDetail(kbDocuments);
    }
  }

  async function createKbFolder() {
    if (!kbCurrent) return;
    const name = prompt('新建文件夹名称');
    if (!name || !name.trim()) return;
    try {
      const created = await window.HCApi.request('/ai/kbs/' + kbCurrent.id + '/folders', {
        method: 'POST',
        body: { name: name.trim(), parentId: kbSelectedFolderId || null }
      });
      kbSelectedFolderId = String(created.id);
      await refreshKbPage(kbCurrent.id);
      showToast('文件夹已创建');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function renameKbFolder(folderId, currentName) {
    if (!kbCurrent) return;
    const name = prompt('重命名文件夹', currentName || '');
    if (!name || !name.trim() || name.trim() === currentName) return;
    try {
      await window.HCApi.request('/ai/kbs/' + kbCurrent.id + '/folders/' + folderId, {
        method: 'PATCH', body: { name: name.trim() }
      });
      await refreshKbPage(kbCurrent.id);
      showToast('文件夹已重命名');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteKbFolder(folderId, name) {
    if (!kbCurrent) return;
    if (!confirm('删除文件夹「' + name + '」？请先移走其中的文档和子文件夹。')) return;
    try {
      await window.HCApi.request('/ai/kbs/' + kbCurrent.id + '/folders/' + folderId,
        { method: 'DELETE' });
      kbSelectedFolderId = null;
      await refreshKbPage(kbCurrent.id);
      showToast('文件夹已删除');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function kbFolderOptions(folders, depth) {
    return (folders || []).map((folder) =>
      '<option value="' + folder.id + '">' +
        '&nbsp;'.repeat(depth * 2) + esc(folder.path || folder.name) +
      '</option>' +
      kbFolderOptions(folder.children || [], depth + 1)).join('');
  }

  function openKbDocMove(kbId, documentId, name) {
    showModal(
      '<h3>移动文档</h3>' +
      '<form id="kbMoveDocForm" data-kb="' + kbId + '" data-doc="' + documentId + '">' +
        '<div class="kb-hint" style="margin-bottom:10px">' + esc(name || '') + '</div>' +
        '<div class="field"><label>目标文件夹</label>' +
          '<select name="folderId"><option value="">根目录</option>' +
            kbFolderOptions(kbFolderTree, 0) + '</select></div>' +
        '<div class="modal-actions">' +
          '<button class="btn-soft" type="button" data-action="modal-close">取消</button>' +
          '<button class="btn-primary" type="submit">移动</button>' +
        '</div>' +
      '</form>'
    );
  }

  async function submitKbMove(form) {
    const folderValue = form.querySelector('select[name="folderId"]');
    const folderId = folderValue && folderValue.value ? folderValue.value : null;
    try {
      await window.HCApi.request(
        '/ai/kbs/' + form.dataset.kb + '/documents/' + form.dataset.doc + '/folder',
        { method: 'PATCH', body: { folderId } });
      await refreshKbPage(form.dataset.kb);
      showToast('文档已移动');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function submitKbUpload(form) {
    const input = form.querySelector('input[name="file"]');
    const file = input && input.files ? input.files[0] : null;
    if (!file) {
      showToast('请选择文档');
      return;
    }
    const data = new FormData();
    data.append('file', file);
    const title = form.querySelector('input[name="title"]');
    if (title && title.value.trim()) data.append('title', title.value.trim());
    if (form.dataset.folder) data.append('folderId', form.dataset.folder);
    const submit = form.querySelector('button[type="submit"]');
    if (submit) {
      submit.disabled = true;
      submit.textContent = '上传中…';
    }
    try {
      const uploaded = await window.HCApi.request('/ai/kbs/' + form.dataset.kb + '/documents', {
        method: 'POST', body: data
      });
      kbDocStatuses.set(String(uploaded.id), 'PENDING');
      showToast('「' + (uploaded.title || file.name) + '」已上传，正在后台解析…');
      await refreshKbPage(form.dataset.kb);
    } catch (e) {
      handleLoadError(e);
    } finally {
      if (submit && submit.isConnected) {
        submit.disabled = false;
        submit.textContent = '上传并入库';
      }
    }
  }

  async function deleteKbDocument(kbId, documentId) {
    if (!confirm('删除这个文档及其全部切片？')) return;
    try {
      await window.HCApi.request('/ai/kbs/' + kbId + '/documents/' + documentId,
        { method: 'DELETE' });
      showToast('文档已删除');
      await refreshKbPage(kbId);
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function reindexKbDocument(kbId, documentId) {
    try {
      await window.HCApi.request('/ai/kbs/' + kbId + '/documents/' + documentId + '/reindex',
        { method: 'POST' });
      showToast('已提交重建索引任务');
      await refreshKbPage(kbId);
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openKbChunks(kbId, documentId) {
    try {
      const chunks = await window.HCApi.request(
        '/ai/kbs/' + kbId + '/documents/' + documentId + '/chunks');
      const rows = (chunks || []).length
        ? chunks.map((chunk) =>
            '<div class="kb-chunk"><div class="kb-chunk-head">#' + (chunk.chunkIndex + 1) +
              (chunk.pageNo ? ' · 第 ' + chunk.pageNo + ' 页' : '') +
              (chunk.sectionTitle ? ' · ' + esc(chunk.sectionTitle) : '') + '</div>' +
              '<div class="kb-chunk-text">' + esc(chunk.content) + '</div></div>').join('')
        : '<div class="empty" style="padding:18px">暂无切片</div>';
      showModal('<h3>文档切片</h3>' + rows +
        '<div class="modal-actions"><button class="btn-soft" data-action="open-kb" data-kb="' +
        kbId + '" data-name="' + esc(kbCurrent ? kbCurrent.name : '知识库') + '">返回</button></div>');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openKbVersions(kbId, documentId, name) {
    try {
      const versions = await window.HCApi.request(
        '/ai/kbs/' + kbId + '/documents/' + documentId + '/versions');
      const rows = (versions || []).length
        ? versions.map((version) =>
            '<div class="kb-doc-row"><div class="kb-doc-main">' +
              '<div class="kb-doc-title">v' + Number(version.version) +
                (version.current ? ' <span class="tag">当前</span>' : '') + ' ' +
                kbStatusTag(version.status) + '</div>' +
              '<div class="kb-doc-sub">' + esc(version.fileName) + ' · ' +
                esc(formatBytes(version.sizeBytes || 0)) + ' · ' +
                Number(version.chunkCount || 0) + ' 个切片 · ' +
                esc(formatListTime(version.createdAt)) + '</div>' +
              (version.errorMessage
                ? '<div class="kb-doc-error">' + esc(version.errorMessage) + '</div>' : '') +
            '</div><div class="kb-doc-actions">' +
              (kbCurrent && kbCurrent.canWrite && !version.current && version.status === 'READY'
                ? '<button class="btn-soft" data-action="restore-kb-version" data-kb="' + kbId +
                  '" data-doc="' + documentId + '" data-version="' + version.version +
                  '">恢复此版本</button>' : '') +
            '</div></div>').join('')
        : '<div class="empty" style="padding:18px">暂无版本记录</div>';
      showModal(
        '<h3>版本历史 · ' + esc(name || '文档') + '</h3>' +
        (kbCurrent && kbCurrent.canWrite
          ? '<form id="kbVersionForm" data-kb="' + kbId + '" data-doc="' + documentId +
              '" class="kb-upload-form">' +
              '<div class="field"><label>上传新版本</label>' +
                '<input name="file" type="file" accept=".pdf,.docx,.md,.txt" required></div>' +
              '<div class="field"><label>新标题（可选）</label>' +
                '<input name="title" maxlength="200" placeholder="不填则沿用文件名"></div>' +
              '<div class="modal-actions"><button class="btn-primary" type="submit">上传新版本</button></div>' +
            '</form>' : '') +
        '<div class="kb-doc-list" style="max-height:360px">' + rows + '</div>' +
        '<div class="modal-actions">' +
          '<button class="btn-soft" data-action="open-kb" data-kb="' + kbId +
            '" data-name="' + esc(kbCurrent ? kbCurrent.name : '知识库') + '">返回知识库</button>' +
          '<button class="btn-soft" data-action="modal-close">关闭</button></div>'
      );
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function submitKbVersion(form) {
    const input = form.querySelector('input[name="file"]');
    const file = input && input.files ? input.files[0] : null;
    if (!file) {
      showToast('请选择新版本文件');
      return;
    }
    const data = new FormData();
    data.append('file', file);
    const title = form.querySelector('input[name="title"]');
    if (title && title.value.trim()) data.append('title', title.value.trim());
    if (form.dataset.folder) data.append('folderId', form.dataset.folder);
    const submit = form.querySelector('button[type="submit"]');
    if (submit) {
      submit.disabled = true;
      submit.textContent = '上传中…';
    }
    try {
      await window.HCApi.request('/ai/kbs/' + form.dataset.kb + '/documents/' +
        form.dataset.doc + '/versions', { method: 'POST', body: data });
      showToast('新版本已上传，正在后台重新入库');
      await refreshKbPage(form.dataset.kb);
    } catch (e) {
      handleLoadError(e);
    } finally {
      if (submit && submit.isConnected) {
        submit.disabled = false;
        submit.textContent = '上传新版本';
      }
    }
  }

  async function restoreKbVersion(kbId, documentId, version) {
    if (!confirm('把这个历史版本恢复为新的当前版本？')) return;
    try {
      await window.HCApi.request('/ai/kbs/' + kbId + '/documents/' + documentId +
        '/versions/' + version + '/restore', { method: 'POST' });
      showToast('已提交版本恢复，正在重新入库');
      await refreshKbPage(kbId);
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openKbAcl(kbId, name) {
    try {
      const acls = await window.HCApi.request('/ai/kbs/' + kbId + '/acl');
      const rows = (acls || []).length
        ? acls.map((acl) =>
            '<div class="kb-row"><div class="kb-row-main">' +
              '<div class="kb-row-title">' + esc(acl.nickname || acl.username || ('用户 ' + acl.userId)) +
                ' <span class="tag">' + esc(acl.permission) + '</span></div>' +
              '<div class="kb-row-sub">@' + esc(acl.username || '') + ' · ' +
                esc(formatListTime(acl.createdAt)) + '</div></div>' +
              '<div class="kb-row-actions"><button class="btn-soft danger" data-action="revoke-kb-acl"' +
                ' data-kb="' + kbId + '" data-user="' + acl.userId + '">移除</button></div></div>').join('')
        : '<div class="empty" style="padding:14px">还没有额外授权；知识库所有者与群管理员默认拥有权限</div>';
      showModal(
        '<h3>成员权限 · ' + esc(name || '知识库') + '</h3>' +
        '<div class="kb-hint" style="margin-bottom:8px">READ 可检索；WRITE 可上传/删除文档；MANAGE 还可管理知识库与授权。</div>' +
        '<form id="kbAclForm" data-kb="' + kbId + '" class="kb-create-form">' +
          '<div class="field"><label>用户名</label>' +
            '<input name="username" maxlength="64" placeholder="被授权用户的登录名" required></div>' +
          '<div class="field"><label>权限</label><select name="permission">' +
            '<option value="READ">READ · 仅检索</option>' +
            '<option value="WRITE">WRITE · 检索 + 编辑文档</option>' +
            '<option value="MANAGE">MANAGE · 完整管理</option></select></div>' +
          '<div class="modal-actions"><button class="btn-primary" type="submit">授权</button></div>' +
        '</form>' +
        '<div class="kb-list" style="max-height:260px">' + rows + '</div>' +
        '<div class="modal-actions"><button class="btn-soft" data-action="open-kb" data-kb="' + kbId +
          '" data-name="' + esc(name || '知识库') + '">返回</button>' +
          '<button class="btn-soft" data-action="modal-close">关闭</button></div>'
      );
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function grantKbAcl(form) {
    const data = new FormData(form);
    const username = String(data.get('username') || '').trim();
    if (!username) {
      showToast('请填写用户名');
      return;
    }
    try {
      await window.HCApi.request('/ai/kbs/' + form.dataset.kb + '/acl', {
        method: 'POST',
        body: { username, permission: String(data.get('permission') || 'READ') }
      });
      showToast('授权成功');
      await openKbAcl(form.dataset.kb, kbCurrent ? kbCurrent.name : '知识库');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function revokeKbAcl(kbId, userId) {
    if (!confirm('移除该用户的显式权限？')) return;
    try {
      await window.HCApi.request('/ai/kbs/' + kbId + '/acl/' + userId, { method: 'DELETE' });
      showToast('权限已移除');
      await openKbAcl(kbId, kbCurrent ? kbCurrent.name : '知识库');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function openKbUsage() {
    try {
      const usage = await window.HCApi.request('/ai/usage?days=30');
      const items = (usage.items || []).length
        ? usage.items.map((item) =>
            '<div class="kb-row"><div class="kb-row-main">' +
              '<div class="kb-row-title">' + esc(item.date) + ' · ' + esc(item.type) + '</div>' +
              '<div class="kb-row-sub">' + esc(item.model) + ' · ' +
                Number(item.requestCount || 0) + ' 次 · ' +
                Number(item.inputTokens || 0).toLocaleString() + ' 入 / ' +
                Number(item.outputTokens || 0).toLocaleString() + ' 出 tokens · ¥' +
                Number(item.costCny || 0).toFixed(4) + '</div></div></div>').join('')
        : '<div class="empty" style="padding:14px">暂无用量记录</div>';
      showModal(
        '<h3>AI 用量与成本</h3>' +
        '<div class="kb-busy-banner" style="margin-bottom:12px">' +
          '今日 tokens：' + Number(usage.todayTokens || 0).toLocaleString() +
          ' / 预算 ' + Number(usage.dailyTokenBudget || 0).toLocaleString() +
          ' · 本月成本：¥' + Number(usage.monthCostCny || 0).toFixed(2) +
          ' / 预算 ¥' + Number(usage.monthlyCostBudgetCny || 0).toFixed(2) +
          (usage.dailyBudgetExceeded || usage.monthlyBudgetExceeded ? ' · <b>已超预算</b>' : '') +
        '</div>' +
        '<div class="kb-list" style="max-height:380px">' + items + '</div>' +
        '<div class="modal-actions"><button class="btn-soft" data-action="open-kb-manager">返回知识库</button>' +
          '<button class="btn-soft" data-action="modal-close">关闭</button></div>'
      );
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function submitKbSearch(form) {
    const input = form.querySelector('input[name="query"]');
    const query = input ? input.value.trim() : '';
    if (!query) {
      showToast('请输入检索内容');
      return;
    }
    const box = $('#kbSearchResults');
    if (box) box.innerHTML = '<div class="kb-hint">检索中…</div>';
    try {
      const citations = await window.HCApi.request('/ai/kbs/' + form.dataset.kb + '/search-test', {
        method: 'POST', body: { query }
      });
      if (!box) return;
      box.innerHTML = (citations || []).length
        ? citations.map((citation, index) =>
            '<div class="kb-citation"><div class="kb-citation-head">[' + (index + 1) + '] ' +
              esc(citation.title || '知识库') +
              (citation.pageNo ? ' · 第 ' + citation.pageNo + ' 页' : '') +
              (citation.score == null ? '' : ' · ' + Number(citation.score).toFixed(3)) + '</div>' +
              '<div class="kb-citation-text">' + esc(citation.snippet || '') + '</div></div>').join('')
        : '<div class="kb-hint">没有命中内容</div>';
    } catch (e) {
      if (box) box.innerHTML = '<div class="kb-hint">' + esc(e.message || '检索失败') + '</div>';
    }
  }


  return {
    viewHtml: knowledgeViewHtml,
    openView: openKnowledgeView,
    openManager: openKbManager,
    createBase: createKnowledgeBase,
    deleteBase: deleteKnowledgeBase,
    openDetail: openKbDetail,
    loadKb: loadKnowledgeKb,
    openFolder: openKbFolder,
    createFolder: createKbFolder,
    renameFolder: renameKbFolder,
    deleteFolder: deleteKbFolder,
    openDocMove: openKbDocMove,
    submitMove: submitKbMove,
    submitUpload: submitKbUpload,
    deleteDocument: deleteKbDocument,
    reindexDocument: reindexKbDocument,
    openChunks: openKbChunks,
    openVersions: openKbVersions,
    submitVersion: submitKbVersion,
    restoreVersion: restoreKbVersion,
    openAcl: openKbAcl,
    grantAcl: grantKbAcl,
    revokeAcl: revokeKbAcl,
    openUsage: openKbUsage,
    submitSearch: submitKbSearch,
    stopPolling,
    reset
  };
}
