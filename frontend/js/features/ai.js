import { $, esc } from '../core/dom.js';
import { showModal, showToast } from '../core/ui.js';
import { formatListTime } from '../core/format.js';
import { citationHtml } from '../core/citations.js';

export function createAiFeature(deps) {
  const {
    render,
    renderMain,
    renderListContent,
    handleLoadError,
    closeModal,
    isActiveView,
    setMobileContentOpen,
    getListQuery,
    enterNewConversationView,
    getMe
  } = deps;

  let aiScope = null;
  let aiScopeLoading = false;
  let aiConversations = [];
  let aiConversationId = null;
  let aiMessages = [];
  let aiConversationsLoading = false;
  let aiMessagesLoading = false;
  let aiSending = false;
  let aiRegenerating = false;
  let aiStreamController = null;
  let aiHasEarlier = false;
  let aiLoadingEarlier = false;
  let aiSelectionMode = false;
  let aiSelectedIds = new Set();

  function reset() {
    aiScope = null;
    aiScopeLoading = false;
    aiConversations = [];
    aiConversationId = null;
    aiMessages = [];
    aiConversationsLoading = false;
    aiMessagesLoading = false;
    aiSending = false;
    aiRegenerating = false;
    if (aiStreamController) {
      aiStreamController.abort();
      aiStreamController = null;
    }
    aiHasEarlier = false;
    aiLoadingEarlier = false;
    aiSelectionMode = false;
    aiSelectedIds = new Set();
  }

  function renderListPanel() {
    $('#listTitle').textContent = 'AI 对话';
    $('#listSub').textContent = '每个会话独立记忆和知识库范围';
    const input = $('#listSearch');
    input.placeholder = '搜索 AI 对话';
    input.value = getListQuery();
    $('#listAction').innerHTML = '<svg><use href="#i-plus"/></svg><span>新对话</span>';
    $('#listAction').title = '新建 AI 对话';
    renderConversationList();
  }

  function filteredConversations() {
    const query = getListQuery().toLowerCase();
    return aiConversations.filter((item) =>
      !query || String(item.title || '').toLowerCase().includes(query)
        || String(item.preview || '').toLowerCase().includes(query));
  }

  function selectionToolbarHtml(total) {
    const selectedCount = aiSelectedIds.size;
    const visible = filteredConversations();
    const allSelected = visible.length > 0
      && visible.every((item) => aiSelectedIds.has(String(item.id)));
    const actions = aiSelectionMode
      ? '<button type="button" class="ai-conv-tool" data-action="ai-select-all">' +
          (allSelected ? '取消全选' : '全选') + '</button>' +
        '<button type="button" class="ai-conv-tool" data-action="ai-select-cancel">取消</button>' +
        '<button type="button" class="ai-conv-tool danger" data-action="ai-delete-selected"' +
          (selectedCount ? '' : ' disabled') + '>删除' +
          (selectedCount ? ' (' + selectedCount + ')' : '') + '</button>'
      : (total
          ? '<button type="button" class="ai-conv-tool" data-action="ai-select-mode">多选</button>'
          : '');
    return '<div class="ai-conv-toolbar' + (aiSelectionMode ? ' selecting' : '') + '">' +
      '<span class="ai-conv-toolbar-label">' +
        (aiSelectionMode ? '已选 ' + selectedCount + ' 个' : '全部对话 · ' + total) +
      '</span>' +
      '<div class="ai-conv-toolbar-actions">' + actions + '</div>' +
    '</div>';
  }

  function renderConversationList() {
    const box = $('#listContent');
    if (!box) return;
    if (aiConversationsLoading) {
      box.innerHTML = '<div class="ai-list-loading"><span class="kb-spinner"></span>加载对话…</div>';
      return;
    }
    const query = getListQuery().toLowerCase();
    const conversations = filteredConversations();
    if (aiSelectionMode && !aiConversations.length) {
      aiSelectionMode = false;
      aiSelectedIds.clear();
    }
    let html = selectionToolbarHtml(aiConversations.length);
    if (!conversations.length) {
      html += '<div class="empty" style="padding:24px 14px">' +
        '<div class="empty-icon">✨</div>' +
        (query ? '没有匹配的对话' : '还没有 AI 对话') +
        (query ? '' : '<div style="margin-top:12px">' +
          '<button class="btn-soft" data-action="new-ai-conversation">开始新对话</button></div>') +
        '</div>';
      box.innerHTML = html;
      return;
    }
    html += conversations.map((item) => {
      const id = String(item.id);
      const active = id === String(aiConversationId);
      const selected = aiSelectedIds.has(id);
      const leading = aiSelectionMode
        ? '<span class="ai-conv-check" aria-hidden="true">' + (selected ? '✓' : '') + '</span>'
        : '<div class="ai-conv-icon">✦</div>';
      const more = aiSelectionMode ? '' :
        '<button class="ai-conv-more" type="button" data-action="ai-conv-menu" ' +
          'data-conv="' + esc(id) + '" title="会话操作">⋯</button>';
      return '<div class="chat-item ai-conv-item' +
          (active ? ' active' : '') + (aiSelectionMode ? ' selecting' : '') +
          (selected ? ' selected' : '') + '" ' +
          'data-action="open-ai-conversation" data-conv="' + esc(id) + '">' +
          leading +
          '<div class="chat-main">' +
            '<div class="chat-row"><span class="chat-name">' + esc(item.title || '新对话') + '</span>' +
              '<span class="chat-time">' +
                esc(formatListTime(item.lastMessageAt || item.createdAt)) + '</span></div>' +
            '<div class="chat-row"><span class="chat-preview">' +
              esc(item.preview || '开始新的对话') + '</span></div>' +
          '</div>' + more +
        '</div>';
    }).join('');
    box.innerHTML = html;
  }

  function exitSelection() {
    aiSelectionMode = false;
    aiSelectedIds.clear();
  }

  function toggleSelectMode() {
    if (aiSelectionMode) {
      exitSelection();
    } else {
      aiSelectionMode = true;
      aiSelectedIds.clear();
    }
    renderConversationList();
  }

  function selectAllConversations() {
    const visible = filteredConversations();
    const allSelected = visible.length > 0
      && visible.every((item) => aiSelectedIds.has(String(item.id)));
    if (allSelected) {
      visible.forEach((item) => aiSelectedIds.delete(String(item.id)));
    } else {
      visible.forEach((item) => aiSelectedIds.add(String(item.id)));
    }
    renderConversationList();
  }

  function toggleConversationSelection(id) {
    const key = String(id);
    if (aiSelectedIds.has(key)) aiSelectedIds.delete(key);
    else aiSelectedIds.add(key);
    renderConversationList();
  }

  async function deleteSelectedConversations() {
    if (!aiSelectedIds.size) return;
    if (aiSending || aiRegenerating) {
      showToast('请先停止生成，再删除对话');
      return;
    }
    const ids = Array.from(aiSelectedIds);
    if (!confirm('确定删除选中的 ' + ids.length + ' 个 AI 对话及其全部历史消息吗？')) return;
    const results = await Promise.all(ids.map(async (id) => {
      try {
        await window.HCApi.request('/ai/conversations/' + encodeURIComponent(id), {
          method: 'DELETE'
        });
        return { id, ok: true };
      } catch (e) {
        return { id, ok: false, error: e };
      }
    }));
    const deleted = new Set(results.filter((item) => item.ok).map((item) => item.id));
    const failed = results.filter((item) => !item.ok);
    if (deleted.size) {
      aiConversations = aiConversations.filter((item) => !deleted.has(String(item.id)));
      if (aiConversationId && deleted.has(String(aiConversationId))) {
        aiConversationId = null;
        aiMessages = [];
        aiScope = null;
        aiHasEarlier = false;
        aiLoadingEarlier = false;
      }
    }
    exitSelection();
    if (aiConversations.length && !aiConversationId) {
      await openAiConversation(aiConversations[0].id);
    } else {
      renderListContent();
      if (isActiveView()) render();
    }
    if (failed.length) {
      showToast('已删除 ' + deleted.size + ' 个，' + failed.length + ' 个删除失败');
    } else {
      showToast('已删除 ' + deleted.size + ' 个对话');
    }
  }

  function scopeLabel() {
    if (!aiConversationId) return '知识库：未选择';
    if (!aiScope) return '知识库：加载中…';
    const items = aiScope.items || [];
    if (!items.length) return '知识库：不使用';
    if (aiScope.defaultScope) return '知识库：默认范围';
    if (items.length === 1) {
      const item = items[0];
      if (item.wholeKb) return '知识库：' + (item.kbName || ('知识库 ' + item.kbId));
      const folder = (item.folders || [])[0];
      if (folder) return '知识库：' + (folder.path || folder.name);
      return '知识库：' + (item.kbName || '未选择');
    }
    return '知识库：' + items.length + ' 个';
  }

  function scopeRowHtml() {
    const label = scopeLabel();
    return '<div class="ai-scope-row">' +
      '<button type="button" class="ai-scope-chip" data-action="open-kb-scope" title="选择本次检索范围">' +
        '<svg><use href="#i-book"/></svg>' +
        '<span class="ai-scope-label">' + esc(label) + '</span>' +
        '<span class="ai-scope-edit">切换</span>' +
      '</button>' +
      (aiScope && !aiScope.defaultScope
        ? '<button type="button" class="ai-scope-reset" data-action="reset-kb-scope">恢复默认</button>'
        : '') +
      (aiScope && aiScope.defaultScope
        ? '<span class="ai-scope-badge">默认</span>' : '') +
    '</div>';
  }


  function kbScopeShort(scope) {
    if (scope === 'PERSONAL') return '个人';
    if (scope === 'GROUP') return '群';
    return '全局';
  }

  function currentScopeValue() {
    if (!aiScope || aiScope.defaultScope) return 'default';
    const item = (aiScope.items || [])[0];
    if (!item) return 'none';
    if (item.wholeKb) return 'kb:' + item.kbId;
    const folder = (item.folders || [])[0];
    return folder ? 'folder:' + item.kbId + ':' + folder.id : 'none';
  }

  function scopeFolderRadios(folders, kbId, selectedValue, depth) {
    return (folders || []).map((folder) => {
      const value = 'folder:' + kbId + ':' + folder.id;
      return '<label class="kb-scope-folder kb-scope-choice" style="padding-left:' +
          (20 + depth * 16) + 'px">' +
          '<input type="radio" name="kbScopeChoice" value="' + value + '"' +
            (selectedValue === value ? ' checked' : '') + '>' +
          '<span class="kb-scope-folder-name">' + esc(folder.name) + '</span>' +
          '<span class="kb-scope-count">' + Number(folder.documentCount || 0) + '</span>' +
        '</label>' +
        scopeFolderRadios(folder.children || [], kbId, selectedValue, depth + 1);
    }).join('');
  }

  function kbScopeGroupHtml(kb, selectedValue, showKbName) {
    const kbValue = 'kb:' + kb.kbId;
    const hasFolders = (kb.folders || []).length > 0;
    return '<div class="kb-scope-group">' +
        '<label class="kb-scope-kb-row kb-scope-choice">' +
          '<input type="radio" name="kbScopeChoice" value="' + kbValue + '"' +
            (selectedValue === kbValue ? ' checked' : '') + '>' +
          '<span class="kb-scope-kb-name">' +
            esc(showKbName ? kb.kbName : '整个知识库') + '</span>' +
          '<span class="tag gray">' + esc(kbScopeShort(kb.scope)) + '</span>' +
          '<span class="kb-scope-kb-hint">' + (hasFolders ? '包含全部文件夹' : '') + '</span>' +
        '</label>' +
        (hasFolders
          ? '<div class="kb-scope-folders">' +
              scopeFolderRadios(kb.folders, kb.kbId, selectedValue, 0) + '</div>'
          : '') +
      '</div>';
  }

  function kbScopeSection(title, kbs, selectedValue) {
    if (!kbs.length) return '';
    const showKbName = !(kbs.length === 1 && kbs[0].kbName === '我的知识库');
    return '<div class="kb-scope-section">' +
        '<div class="kb-scope-section-title">' + esc(title) + '</div>' +
        kbs.map((kb) => kbScopeGroupHtml(kb, selectedValue, showKbName)).join('') +
      '</div>';
  }

  async function openKbScopePicker() {
    if (!aiConversationId) {
      try {
        await ensureAiConversation();
      } catch (e) {
        handleLoadError(e);
        return;
      }
    }
    let tree;
    try {
      [tree] = await Promise.all([
        window.HCApi.request('/ai/kb-tree'),
        aiScope ? Promise.resolve() : refreshAiScope()
      ]);
    } catch (e) {
      handleLoadError(e);
      return;
    }
    if (!aiScope) {
      showToast('知识库范围加载失败，请稍后重试');
      return;
    }
    const selectedValue = currentScopeValue();
    const mine = (tree || []).filter((kb) => kb.scope === 'PERSONAL'
      && (kb.mine === true || (kb.mine !== false && String(kb.ownerId) === String(getMe().id))));
    const shared = (tree || []).filter((kb) => kb.scope === 'PERSONAL' && !mine.includes(kb));
    const groups = (tree || []).filter((kb) => kb.scope === 'GROUP');
    const globals = (tree || []).filter((kb) => kb.scope === 'GLOBAL');
    const sections = kbScopeSection('我的知识库', mine, selectedValue) +
      kbScopeSection('共享给我的', shared, selectedValue) +
      kbScopeSection('群知识库', groups, selectedValue) +
      kbScopeSection('公共知识库', globals, selectedValue);
    showModal(
      '<h3>选择知识库</h3>' +
      '<div class="kb-scope-tip">选一个目录作为本次对话的检索范围；选父目录会自动包含子目录。' +
        '群知识库需要手动选择。</div>' +
      '<form id="kbScopeForm" class="kb-scope-form">' +
        '<div class="kb-scope-list">' +
          '<label class="kb-scope-default kb-scope-choice">' +
            '<input type="radio" name="kbScopeChoice" value="default"' +
              (selectedValue === 'default' ? ' checked' : '') + '>' +
            '<span><b>默认范围</b><small>我的知识库 + 公共知识库</small></span>' +
          '</label>' +
          (sections || '<div class="empty" style="padding:18px">暂无可读知识库</div>') +
          '<label class="kb-scope-default kb-scope-choice">' +
            '<input type="radio" name="kbScopeChoice" value="none"' +
              (selectedValue === 'none' ? ' checked' : '') + '>' +
            '<span><b>不使用知识库</b><small>只使用通用知识和内置 FAQ</small></span>' +
          '</label>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button class="btn-soft" type="button" data-action="open-knowledge">管理我的知识库</button>' +
          '<button class="btn-soft" type="button" data-action="modal-close">取消</button>' +
          '<button class="btn-primary" type="submit">确定</button>' +
        '</div>' +
      '</form>'
    );
  }

  async function saveAiScope(form) {
    if (!aiConversationId) return;
    const choice = form.querySelector('input[name="kbScopeChoice"]:checked');
    const value = choice ? choice.value : 'default';
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      if (value === 'default') {
        await window.HCApi.request('/ai/chat/scope?sessionId=' +
          encodeURIComponent(aiConversationId), { method: 'DELETE' });
        aiScope = await window.HCApi.request('/ai/chat/scope?sessionId=' +
          encodeURIComponent(aiConversationId));
      } else if (value === 'none') {
        aiScope = await window.HCApi.request('/ai/chat/scope', {
          method: 'PUT', body: { sessionId: aiConversationId, items: [] }
        });
      } else if (value.startsWith('kb:')) {
        aiScope = await window.HCApi.request('/ai/chat/scope', {
          method: 'PUT',
          body: { sessionId: aiConversationId, items: [{ kbId: value.slice(3), folderIds: [] }] }
        });
      } else if (value.startsWith('folder:')) {
        const [, kbId, folderId] = value.split(':');
        aiScope = await window.HCApi.request('/ai/chat/scope', {
          method: 'PUT',
          body: {
            sessionId: aiConversationId,
            items: [{ kbId, folderIds: [folderId] }]
          }
        });
      }
      closeModal();
      renderMain();
      showToast(value === 'none' ? '已设为不使用知识库' : '知识库已切换');
    } catch (e) {
      handleLoadError(e);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function resetAiScope() {
    if (!aiConversationId) return;
    try {
      await window.HCApi.request('/ai/chat/scope?sessionId=' +
        encodeURIComponent(aiConversationId), { method: 'DELETE' });
      aiScope = await window.HCApi.request('/ai/chat/scope?sessionId=' +
        encodeURIComponent(aiConversationId));
      closeModal();
      renderMain();
      showToast('已恢复默认检索范围');
    } catch (e) {
      handleLoadError(e);
    }
  }


  function aiConversationById(id) {
    return aiConversations.find((item) => String(item.id) === String(id)) || null;
  }

  function currentAiConversation() {
    return aiConversationId ? aiConversationById(aiConversationId) : null;
  }

  function aiConversationTitle() {
    const conversation = currentAiConversation();
    return conversation && conversation.title ? conversation.title : 'AI 助手';
  }

  function formatAiMessageTime(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const now = new Date();
    const sameDay = date.getFullYear() === now.getFullYear()
      && date.getMonth() === now.getMonth()
      && date.getDate() === now.getDate();
    const time = date.toLocaleTimeString('zh-CN', {
      hour: '2-digit', minute: '2-digit', hour12: false
    });
    if (sameDay) return time;
    return String(date.getMonth() + 1).padStart(2, '0') + '-' +
      String(date.getDate()).padStart(2, '0') + ' ' + time;
  }

  function aiMessageRowHtml(message, isLastAssistant) {
    const role = message.role === 'user' ? 'user' : 'assistant';
    const roleLabel = role === 'user' ? '我' : 'AI';
    const timeValue = role === 'assistant'
      ? (message.completedAt || message.createdAt)
      : message.createdAt;
    const timeText = message.streaming ? '' : formatAiMessageTime(timeValue);
    const roleHtml = '<div class="ai-role"><span>' + roleLabel + '</span>' +
      (timeText ? '<span class="ai-msg-time" title="' + esc(String(timeValue || '')) + '">' +
        esc(timeText) + '</span>' : '') + '</div>';
    if (role === 'assistant' && message.thinking) {
      return '<div class="ai-msg assistant">' + roleHtml +
        '<div class="ai-bubble ai-thinking">正在思考' +
        '<span class="typing"><span></span><span></span><span></span></span></div></div>';
    }
    let content;
    if (role === 'assistant' && window.HCMarkdown) {
      content = window.HCMarkdown.render(message.content || '');
    } else {
      content = esc(message.content || '').replace(/\n/g, '<br>');
    }
    const fallback = message.modelAvailable === false
      ? '<div class="ai-fallback-tag">模型暂不可用，已返回降级提示</div>' : '';
    const stopped = message.stopped
      ? '<div class="ai-fallback-tag">已停止生成</div>' : '';
    let actions = '';
    if (role === 'assistant' && !message.thinking && !message.streaming) {
      const persisted = message.id && !String(message.id).startsWith('tmp_');
      const like = message.feedback === 'LIKE';
      const dislike = message.feedback === 'DISLIKE';
      actions = '<div class="ai-msg-actions">' +
        (persisted
          ? '<button type="button" class="ai-action' + (like ? ' active' : '') + '" ' +
              'data-action="ai-feedback" data-message-id="' + esc(String(message.id)) + '" ' +
              'data-feedback="LIKE" aria-pressed="' + (like ? 'true' : 'false') + '" ' +
              'title="回答有帮助">👍</button>' +
            '<button type="button" class="ai-action' + (dislike ? ' active' : '') + '" ' +
              'data-action="ai-feedback" data-message-id="' + esc(String(message.id)) + '" ' +
              'data-feedback="DISLIKE" aria-pressed="' + (dislike ? 'true' : 'false') + '" ' +
              'title="回答没帮助">👎</button>'
          : '') +
        (isLastAssistant
          ? '<button type="button" class="ai-action ai-action-text" data-action="ai-regenerate" ' +
              'title="重新生成回答"' + (aiRegenerating ? ' disabled' : '') + '>' +
              (aiRegenerating ? '生成中…' : '重新生成') + '</button>'
          : '') +
      '</div>';
    }
    return '<div class="ai-msg ' + role + '">' +
      roleHtml +
      '<div class="ai-bubble">' + content + fallback + stopped +
        citationHtml(message.citations) + '</div>' + actions + '</div>';
  }

  function aiEmptyHtml() {
    return '<div class="ai-empty">' +
      '<div class="ai-empty-icon">✦</div>' +
      '<h3>开始一个新的对话</h3>' +
      '<p>选择知识库后可以只在自己的资料里提问；每个对话独立记忆和范围。</p>' +
      '<div class="ai-suggestions">' +
        '<button type="button" class="ai-suggestion" data-action="ai-suggestion" ' +
          'data-prompt="帮我整理一份 408 考研的复习计划">整理 408 复习计划</button>' +
        '<button type="button" class="ai-suggestion" data-action="ai-suggestion" ' +
          'data-prompt="用三句话介绍一下 HelloChat 的架构">介绍 HelloChat 架构</button>' +
        '<button type="button" class="ai-suggestion" data-action="ai-suggestion" ' +
          'data-prompt="帮我把下面这段聊天整理成会议纪要：">整理会议纪要</button>' +
      '</div></div>';
  }

  function aiMessagesHtmlView() {
    if (aiMessagesLoading) {
      return '<div class="ai-list-loading"><span class="kb-spinner"></span>加载对话…</div>';
    }
    if (!aiMessages.length) return aiEmptyHtml();
    let lastAssistant = -1;
    for (let i = aiMessages.length - 1; i >= 0; i -= 1) {
      if (aiMessages[i].role === 'assistant') {
        lastAssistant = i;
        break;
      }
    }
    const older = aiHasEarlier
      ? '<div class="ai-load-older"><button type="button" class="btn-soft" ' +
        'data-action="load-older-ai"' + (aiLoadingEarlier ? ' disabled' : '') + '>' +
        (aiLoadingEarlier ? '加载中…' : '加载更早消息') + '</button></div>'
      : '';
    return older + aiMessages.map((message, index) =>
      aiMessageRowHtml(message, index === lastAssistant)).join('');
  }

  function aiViewHtml() {
    const conversation = currentAiConversation();
    const title = aiConversationTitle();
    const subtitle = conversation
      ? '独立记忆 · ' + esc(scopeLabel()) + ' · 流式回答'
      : '新对话 · 选择知识库后提问';
    return '<div class="chat-view ai-workspace">' +
      '<header class="chat-head">' +
        '<div class="chat-head-left">' +
          '<button class="icon-btn mobile-back" data-action="ai-back-to-list" aria-label="返回会话列表">‹</button>' +
          '<div class="who"><div class="who-text"><div class="who-name">' + esc(title) + '</div>' +
            '<div class="who-sub">' + subtitle + '</div></div></div>' +
        '</div>' +
        '<div class="chat-actions">' +
          (conversation
            ? '<button class="icon-btn" data-action="rename-ai-conversation" title="重命名对话">' +
              '<svg><use href="#i-edit"/></svg></button>' : '') +
          '<button class="icon-btn" data-action="open-ai-settings" title="AI 设置">' +
            '<svg><use href="#i-more"/></svg></button>' +
        '</div>' +
      '</header>' +
      '<div class="messages ai-messages" id="aiMessages">' + aiMessagesHtmlView() + '</div>' +
      '<div class="composer ai-composer">' +
        scopeRowHtml() +
        '<div class="composer-box">' +
          '<textarea id="aiInput" rows="1" maxlength="4000" ' +
            'placeholder="' + (aiSending || aiRegenerating
              ? (aiRegenerating ? '正在重新生成…' : 'AI 正在回答…')
              : '输入问题，Enter 发送 · Shift+Enter 换行') + '"' +
            (aiSending || aiRegenerating ? ' disabled' : '') + '></textarea>' +
          (aiSending
            ? '<button class="send-btn stop-btn" data-action="stop-ai" title="停止生成">' +
              '<span class="stop-square"></span></button>'
            : '<button class="send-btn" data-action="send-ai" title="发送"' +
              (aiRegenerating ? ' disabled' : '') +
              '><svg><use href="#i-send"/></svg></button>') +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderAiMessagesOnly(keepScroll) {
    const box = $('#aiMessages');
    if (!box) return;
    const previousHeight = box.scrollHeight;
    const previousTop = box.scrollTop;
    box.innerHTML = aiMessagesHtmlView();
    box.scrollTop = keepScroll
      ? box.scrollHeight - previousHeight + previousTop
      : box.scrollHeight;
  }

  async function loadAiConversations() {
    aiConversationsLoading = true;
    if (isActiveView()) render();
    try {
      aiConversations = await window.HCApi.request('/ai/conversations?limit=50') || [];
      if (aiConversationId && !aiConversationById(aiConversationId)) {
        aiConversationId = null;
        aiMessages = [];
        aiScope = null;
      }
      if (!aiConversationId && aiConversations.length) {
        aiConversationId = String(aiConversations[0].id);
        await loadAiConversationData(aiConversationId);
      } else if (aiConversationId) {
        await loadAiConversationData(aiConversationId);
      } else {
        aiMessages = [];
        aiScope = null;
      }
    } catch (e) {
      handleLoadError(e);
    } finally {
      aiConversationsLoading = false;
      if (isActiveView()) render();
    }
  }

  function aiMessageFromServer(message) {
    return {
      id: String(message.id),
      role: message.role,
      content: message.content || '',
      citations: message.citations || [],
      modelAvailable: message.modelAvailable !== false,
      createdAt: message.createdAt,
      feedback: message.feedback || null,
      completedAt: message.role === 'assistant' ? message.createdAt : null,
      stopped: false,
      thinking: false
    };
  }

  async function loadAiConversationData(conversationId) {
    aiMessagesLoading = true;
    aiHasEarlier = false;
    aiLoadingEarlier = false;
    const [messages, scope] = await Promise.all([
      // 多取一条用于判断是否还有更早消息；界面只展示最近 50 条。
      window.HCApi.request('/ai/conversations/' + encodeURIComponent(conversationId) + '/messages?limit=51'),
      window.HCApi.request('/ai/chat/scope?sessionId=' + encodeURIComponent(conversationId))
        .catch(() => null)
    ]);
    const items = messages || [];
    aiHasEarlier = items.length > 50;
    aiMessages = (items.length > 50 ? items.slice(items.length - 50) : items)
      .map(aiMessageFromServer);
    aiScope = scope || null;
    aiMessagesLoading = false;
  }

  async function loadEarlierAiMessages() {
    if (aiLoadingEarlier || !aiHasEarlier || !aiConversationId || !aiMessages.length) return;
    const beforeId = aiMessages[0].id;
    if (!/^\d+$/.test(String(beforeId))) return;
    aiLoadingEarlier = true;
    renderAiMessagesOnly(true);
    try {
      const items = await window.HCApi.request('/ai/conversations/' +
        encodeURIComponent(aiConversationId) + '/messages?limit=51&beforeId=' +
        encodeURIComponent(beforeId)) || [];
      const seen = new Set(aiMessages.map((message) => String(message.id)));
      const older = items.map(aiMessageFromServer)
        .filter((message) => !seen.has(String(message.id)));
      aiMessages = older.concat(aiMessages);
      aiHasEarlier = items.length > 50;
      aiLoadingEarlier = false;
      renderAiMessagesOnly(true);
    } catch (e) {
      aiLoadingEarlier = false;
      renderAiMessagesOnly(true);
      handleLoadError(e);
    }
  }

  async function openAiConversation(conversationId) {
    aiConversationId = String(conversationId);
    setMobileContentOpen(true);
    aiMessagesLoading = true;
    aiScope = null;
    if (isActiveView()) render();
    try {
      await loadAiConversationData(aiConversationId);
    } catch (e) {
      handleLoadError(e);
      aiMessages = [];
    } finally {
      aiMessagesLoading = false;
      if (isActiveView()) render();
    }
  }

  function newAiConversation() {
    exitSelection();
    enterNewConversationView();
    aiConversationId = null;
    aiMessages = [];
    aiScope = null;
    aiMessagesLoading = false;
    aiSending = false;
    aiRegenerating = false;
    aiHasEarlier = false;
    aiLoadingEarlier = false;
    setMobileContentOpen(true);
    render();
    const input = $('#aiInput');
    if (input) input.focus();
  }

  async function ensureAiConversation() {
    if (aiConversationId) return aiConversationId;
    const created = await window.HCApi.request('/ai/conversations', {
      method: 'POST', body: { title: '新对话' }
    });
    aiConversationId = String(created.id);
    const exists = aiConversations.some((item) => String(item.id) === aiConversationId);
    if (!exists) aiConversations.unshift(created);
    aiScope = null;
    renderListContent();
    return aiConversationId;
  }

  async function refreshAiConversationList() {
    try {
      const list = await window.HCApi.request('/ai/conversations?limit=50') || [];
      aiConversations = list;
      const known = new Set(aiConversations.map((item) => String(item.id)));
      Array.from(aiSelectedIds).forEach((id) => {
        if (!known.has(id)) aiSelectedIds.delete(id);
      });
      if (!aiConversations.length) exitSelection();
      if (aiConversationId && !aiConversationById(aiConversationId)) {
        aiConversationId = null;
      }
      if (isActiveView()) {
        renderListContent();
        render();
      }
    } catch (e) {
      // 列表刷新失败不打断当前回答
    }
  }

  function aiSuggestion(text) {
    const input = $('#aiInput');
    if (!input) return;
    input.value = text;
    input.focus();
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  }

  async function sendAiMessageView() {
    if (aiSending || aiRegenerating) return;
    const input = $('#aiInput');
    const text = input ? input.value.trim() : '';
    if (!text) return;
    if (text.length > 4000) {
      showToast('消息不能超过 4000 字');
      return;
    }
    let conversationId;
    try {
      conversationId = await ensureAiConversation();
      if (!aiScope) {
        await refreshAiScope();
      }
    } catch (e) {
      handleLoadError(e);
      return;
    }
    aiSending = true;
    if (input) input.value = '';
    aiMessages.push({
      id: 'tmp_u_' + Date.now().toString(36), role: 'user',
      content: text, citations: [], modelAvailable: true, createdAt: new Date().toISOString()
    });
    const assistant = {
      id: 'tmp_a_' + Date.now().toString(36), role: 'assistant', content: '',
      citations: [], modelAvailable: true, createdAt: new Date().toISOString(),
      feedback: null, thinking: true, streaming: true
    };
    aiMessages.push(assistant);
    renderAiMessagesOnly();
    renderMain();
    const controller = new AbortController();
    aiStreamController = controller;
    let completed = false;
    let aborted = false;
    let renderTimer = null;
    const scheduleRender = () => {
      if (renderTimer) return;
      renderTimer = setTimeout(() => {
        renderTimer = null;
        renderAiMessagesOnly();
      }, 60);
    };
    let streamError = '';
    try {
      const clientRequestId = 'ai_' + Date.now().toString(36) + '_' +
        Math.random().toString(36).slice(2, 10);
      await window.HCApi.streamRequest('/ai/chat/stream', {
        sessionId: conversationId,
        clientRequestId,
        message: text
      }, (event, data) => {
        if (event === 'meta') {
          assistant.citations = (data && data.citations) || [];
        } else if (event === 'delta') {
          assistant.thinking = false;
          assistant.content += (data && data.content) || '';
          scheduleRender();
        } else if (event === 'done') {
          completed = true;
          assistant.completedAt = new Date().toISOString();
          if (data && data.messageId) {
            assistant.id = String(data.messageId);
          }
        } else if (event === 'error') {
          streamError = (data && data.message) || 'AI 生成失败';
        }
      }, { signal: controller.signal });
    } catch (e) {
      if (e && e.name === 'AbortError') {
        aborted = true;
      } else {
        streamError = e.message || 'AI 生成失败';
      }
    } finally {
      if (renderTimer) {
        clearTimeout(renderTimer);
        renderTimer = null;
      }
      if (aiStreamController === controller) aiStreamController = null;
      assistant.thinking = false;
      assistant.streaming = false;
      if (!assistant.completedAt) assistant.completedAt = new Date().toISOString();
      const stopped = (controller.stopped || aborted) && !completed;
      if (stopped) {
        assistant.stopped = Boolean(assistant.content);
        if (!assistant.content) {
          const index = aiMessages.indexOf(assistant);
          if (index >= 0) aiMessages.splice(index, 1);
        }
      } else if (streamError) {
        assistant.content = assistant.content || ('AI 生成失败：' + streamError);
        assistant.modelAvailable = false;
        showToast(streamError);
      } else if (!assistant.content) {
        assistant.content = 'AI 没有返回内容，请稍后重试。';
        assistant.modelAvailable = false;
      }
      aiSending = false;
      renderMain();
      await refreshAiConversationList();
    }
  }

  function stopAiGeneration() {
    if (!aiStreamController) return;
    const controller = aiStreamController;
    const conversationId = aiConversationId;
    if (conversationId) {
      // 先通知后端取消，再断开本地 SSE；即使后端未及时收到，断开也会触发取消。
      window.HCApi.request('/ai/chat/cancel?sessionId=' + encodeURIComponent(conversationId), {
        method: 'POST'
      }).catch(() => null);
    }
    controller.stopped = true;
    controller.abort();
  }

  async function setAiFeedback(messageId, feedback) {
    if (!aiConversationId) return;
    const message = aiMessages.find((item) => String(item.id) === String(messageId));
    if (!message) return;
    const next = message.feedback === feedback ? 'NONE' : feedback;
    try {
      const updated = await window.HCApi.request('/ai/conversations/' +
        encodeURIComponent(aiConversationId) + '/messages/' +
        encodeURIComponent(String(messageId)) + '/feedback', {
        method: 'POST',
        body: { feedback: next }
      });
      message.feedback = updated && updated.feedback ? updated.feedback : null;
      renderAiMessagesOnly(true);
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function regenerateAiAnswer() {
    if (aiSending || aiRegenerating || !aiConversationId) return;
    const lastAssistant = [...aiMessages].reverse()
      .find((message) => message.role === 'assistant' && !message.thinking);
    if (!lastAssistant) return;
    aiRegenerating = true;
    renderMain();
    try {
      const result = await window.HCApi.request('/ai/conversations/' +
        encodeURIComponent(aiConversationId) + '/regenerate', { method: 'POST' });
      lastAssistant.id = result.messageId ? String(result.messageId) : lastAssistant.id;
      lastAssistant.content = result.answer || '';
      lastAssistant.citations = result.citations || [];
      lastAssistant.modelAvailable = result.modelAvailable !== false;
      lastAssistant.feedback = null;
      lastAssistant.completedAt = new Date().toISOString();
      lastAssistant.stopped = false;
      showToast('已重新生成');
    } catch (e) {
      handleLoadError(e);
    } finally {
      aiRegenerating = false;
      renderMain();
      await refreshAiConversationList();
    }
  }

  function openAiConversationMenu(conversationId) {
    const conversation = aiConversationById(conversationId);
    if (!conversation) return;
    showModal(
      '<h3>对话操作</h3>' +
      '<div class="kb-hint" style="margin-bottom:12px">' + esc(conversation.title || '新对话') + '</div>' +
      '<div class="modal-actions">' +
        '<button class="btn-soft" type="button" data-action="rename-ai-conversation" ' +
          'data-conv="' + esc(conversationId) + '">重命名</button>' +
        '<button class="btn-soft danger" type="button" data-action="delete-ai-conversation" ' +
          'data-conv="' + esc(conversationId) + '">删除</button>' +
        '<button class="btn-soft" type="button" data-action="modal-close">取消</button>' +
      '</div>'
    );
  }

  async function renameAiConversation(conversationId) {
    const id = conversationId || aiConversationId;
    const conversation = aiConversationById(id);
    if (!conversation) return;
    const title = prompt('重命名对话', conversation.title || '新对话');
    if (!title || !title.trim() || title.trim() === conversation.title) return;
    try {
      const updated = await window.HCApi.request('/ai/conversations/' + encodeURIComponent(id), {
        method: 'PATCH', body: { title: title.trim() }
      });
      aiConversations = aiConversations.map((item) =>
        String(item.id) === String(id) ? Object.assign({}, item, updated) : item);
      closeModal();
      render();
      showToast('对话已重命名');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteAiConversation(conversationId) {
    const id = conversationId || aiConversationId;
    const conversation = aiConversationById(id);
    if (!conversation) return;
    if (!confirm('删除对话「' + (conversation.title || '新对话') + '」及其历史消息？')) return;
    try {
      await window.HCApi.request('/ai/conversations/' + encodeURIComponent(id), { method: 'DELETE' });
      aiConversations = aiConversations.filter((item) => String(item.id) !== String(id));
      closeModal();
      if (String(aiConversationId) === String(id)) {
        aiConversationId = null;
        aiMessages = [];
        aiScope = null;
        if (aiConversations.length) {
          await openAiConversation(aiConversations[0].id);
          return;
        }
      }
      render();
      showToast('对话已删除');
    } catch (e) {
      handleLoadError(e);
    }
  }

  function aiBackToList() {
    setMobileContentOpen(false);
    render();
  }

  async function refreshAiScope() {
    if (!aiConversationId) {
      aiScope = null;
      return null;
    }
    if (aiScopeLoading) return aiScope;
    aiScopeLoading = true;
    try {
      aiScope = await window.HCApi.request('/ai/chat/scope?sessionId=' +
        encodeURIComponent(aiConversationId));
    } catch (e) {
      aiScope = null;
    } finally {
      aiScopeLoading = false;
      if (isActiveView()) renderMain();
    }
    return aiScope;
  }

  async function openAiSettings() {
    let status = null;
    let quota = null;
    try {
      [status, quota] = await Promise.all([
        window.HCApi.request('/ai/status'),
        window.HCApi.request('/ai/quota').catch(() => null)
      ]);
    } catch (e) {
      // 状态读取失败不影响打开设置
    }
    const me = getMe();
    const admin = me && me.role === 'ADMIN';
    const conversation = currentAiConversation();
    showModal(
      '<h3>AI 设置</h3>' +
      '<div class="setting-card"><h4>运行状态</h4>' +
        '<div class="setting-row"><div class="setting-label">当前模型</div>' +
          '<div>' + esc(status && status.model ? status.model : '未知') + '</div></div>' +
        '<div class="setting-row"><div class="setting-label">知识库 RAG</div>' +
          '<div>' + (status && status.ragReady ? '已就绪' : '未就绪') + '</div></div>' +
        '<div class="setting-row"><div class="setting-label">检索范围</div>' +
          '<div>' + esc(scopeLabel()) + '</div></div>' +
        '<div class="setting-row"><div class="setting-label">今日额度</div>' +
          '<div>' + (quota && Number(quota.limit) > 0
            ? Number(quota.used || 0).toLocaleString() + ' / ' +
              Number(quota.limit).toLocaleString() + ' tokens'
            : '不限额') + '</div></div>' +
      '</div>' +
      '<div class="setting-card"><h4>对话</h4>' +
        '<div class="setting-row"><div class="setting-label">当前对话</div>' +
          '<div>' + esc(conversation ? (conversation.title || '新对话') : '尚未创建对话') + '</div></div>' +
        '<div class="setting-row"><div class="setting-label">说明</div>' +
          '<div>清空后 AI 不再记得本次上下文，历史消息会被删除</div></div>' +
        '<div class="modal-actions">' +
          '<button class="btn-soft" type="button" data-action="export-ai-chat">导出对话</button>' +
          '<button class="btn-soft danger" type="button" data-action="clear-ai-chat">清空对话</button>' +
          (admin ? '<button class="btn-soft" type="button" data-action="open-kb-usage">AI 用量</button>' : '') +
          '<button class="btn-soft" type="button" data-action="modal-close">关闭</button>' +
        '</div>' +
      '</div>'
    );
  }

  function exportAiChat() {
    const lines = [];
    for (const message of aiMessages || []) {
      if (message.thinking || !message.content) continue;
      lines.push((message.role === 'user' ? '我' : 'AI') + ': ' + message.content);
      if (Array.isArray(message.citations) && message.citations.length) {
        lines.push('参考资料: ' + message.citations.map((citation) =>
          (citation.folderPath ? citation.folderPath + ' / ' : '') +
          (citation.title || '知识库')).join('；'));
      }
    }
    if (!lines.length) {
      showToast('当前没有可导出的对话');
      return;
    }
    const blob = new Blob([lines.join('\n\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'hellochat-ai-chat.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('对话已导出');
  }

  async function clearAiChat() {
    if (!aiConversationId) {
      showToast('当前还没有对话');
      return;
    }
    if (aiSending) {
      showToast('请先停止生成，再清空对话');
      return;
    }
    if (!confirm('清空当前 AI 对话？AI 将不再记得本次上下文。')) return;
    try {
      await window.HCApi.request('/ai/conversations/' +
        encodeURIComponent(aiConversationId) + '/messages', { method: 'DELETE' });
      aiMessages = [];
      aiHasEarlier = false;
      aiLoadingEarlier = false;
      const conversation = currentAiConversation();
      if (conversation) {
        conversation.preview = null;
        conversation.lastMessageAt = null;
      }
      closeModal();
      render();
      showToast('AI 对话已清空');
    } catch (e) {
      handleLoadError(e);
    }
  }


  function getNavigationSnapshot() {
    return {
      conversationId: aiConversationId ? String(aiConversationId) : null
    };
  }

  async function restoreNavigationSnapshot(snapshot, options = {}) {
    exitSelection();
    const id = snapshot && snapshot.conversationId
      ? String(snapshot.conversationId) : null;
    if (!id) {
      // 返回 AI 列表时保留当前会话，让桌面端主区域不突然变成空白；
      // 只有回到“新对话”才清空会话内容。
      if (options.contentOpen) {
        aiConversationId = null;
        aiMessages = [];
        aiScope = null;
        aiHasEarlier = false;
        aiLoadingEarlier = false;
      }
      aiMessagesLoading = false;
      return;
    }
    const changed = String(aiConversationId || '') !== id;
    aiConversationId = id;
    if (changed) {
      aiMessages = [];
      aiScope = null;
      aiHasEarlier = false;
      aiLoadingEarlier = false;
    }
    if (!options.contentOpen || (!changed && aiMessages.length)) return;
    aiMessagesLoading = true;
    try {
      await loadAiConversationData(id);
    } catch (e) {
      aiMessages = [];
      aiScope = null;
    } finally {
      aiMessagesLoading = false;
    }
  }

  return {
    renderListPanel,
    renderConversationList,
    activateConversation: async (id) => {
      if (aiSelectionMode) {
        toggleConversationSelection(id);
        return false;
      }
      await openAiConversation(id);
      return true;
    },
    getNavigationSnapshot,
    restoreNavigationSnapshot,
    toggleSelectMode,
    selectAllConversations,
    exitSelection,
    isSelectionMode: () => aiSelectionMode,
    deleteSelectedConversations,
    scopeLabel,
    scopeRowHtml,
    viewHtml: aiViewHtml,
    loadConversations: loadAiConversations,
    openConversation: openAiConversation,
    newConversation: newAiConversation,
    suggestion: aiSuggestion,
    send: sendAiMessageView,
    stop: stopAiGeneration,
    feedback: setAiFeedback,
    regenerate: regenerateAiAnswer,
    openConversationMenu: openAiConversationMenu,
    renameConversation: renameAiConversation,
    deleteConversation: deleteAiConversation,
    backToList: aiBackToList,
    loadEarlier: loadEarlierAiMessages,
    refreshList: refreshAiConversationList,
    openSettings: openAiSettings,
    exportChat: exportAiChat,
    clearChat: clearAiChat,
    openScopePicker: openKbScopePicker,
    saveScope: saveAiScope,
    resetScope: resetAiScope,
    reset
  };
}
