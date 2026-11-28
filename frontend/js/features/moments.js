import { $, esc } from '../core/dom.js';
import { formatListTime, firstChar, colorFor } from '../core/format.js';
import { avatarHtml } from '../core/avatar.js';
import { showModal, showToast } from '../core/ui.js';

export function createMomentsFeature(deps) {
  const { render, handleLoadError, isActiveView, getMe, getFriends } = deps;

  let momentFeed = [];
  let momentDraft = '';
  let momentImageUrls = [];
  let momentUploading = false;
  let momentVisibility = 'FRIENDS';
  let momentAudienceIds = new Set();
  let momentSearchQuery = '';
  let momentSearchResults = [];
  let momentSearchActive = false;
  let momentsLoaded = false;
  let momentsLoadError = '';
  let momentsCursor = null;

  function resetFeed() {
    momentFeed = [];
    momentsLoaded = false;
    momentsCursor = null;
    momentDraft = '';
    momentImageUrls = [];
    momentUploading = false;
  }

  function reset() {
    resetFeed();
    momentVisibility = 'FRIENDS';
    momentAudienceIds = new Set();
    momentSearchActive = false;
    momentSearchResults = [];
    momentSearchQuery = '';
  }

  function setDraft(value) {
    momentDraft = value;
  }

  function setVisibility(value) {
    momentVisibility = value;
  }

  function toggleAudience(id, checked) {
    if (checked) momentAudienceIds.add(String(id));
    else momentAudienceIds.delete(String(id));
  }

  function restoreDraft() {
    const input = $('#momentInput');
    if (input) input.value = momentDraft;
  }

  function mapMoment(moment) {
    const author = moment.author || {};
    const authorName = author.nickname || author.username || '用户';
    return {
      id: String(moment.id),
      author: {
        id: String(author.id || ''),
        name: authorName,
        username: author.username || '',
        emoji: firstChar(authorName),
        color: colorFor(author.id || authorName)
      },
      text: moment.content || '',
      images: (moment.images || []).map((url) => ({ url })),
      visibility: moment.visibility || 'FRIENDS',
      time: formatListTime(moment.createdAt),
      likes: moment.likeUserNames || [],
      liked: Boolean(moment.likedByMe),
      likeCount: Number(moment.likeCount || 0),
      comments: (moment.comments || []).map((comment) => {
        const commentAuthor = comment.author || {};
        return {
          id: String(comment.id),
          userId: String(commentAuthor.id || ''),
          name: commentAuthor.nickname || commentAuthor.username || '用户',
          text: comment.content || '',
          parentId: comment.parentId == null ? '' : String(comment.parentId),
          replyToUserId: comment.replyToUserId == null ? '' : String(comment.replyToUserId),
          replyToName: comment.replyToName || ''
        };
      })
    };
  }


  async function refreshMoments(append = false) {
    try {
      const cursorPart = append && momentsCursor ? '&beforeId=' + encodeURIComponent(momentsCursor) : '';
      const data = await window.HCApi.request('/moments/feed?limit=20' + cursorPart);
      const mapped = (data.moments || []).map(mapMoment);
      momentFeed = append ? momentFeed.concat(mapped) : mapped;
      momentsCursor = data.nextBeforeId == null ? null : String(data.nextBeforeId);
      momentsLoaded = true;
      momentsLoadError = '';
      if (isActiveView()) render();
    } catch (e) {
      momentsLoaded = true;
      momentsLoadError = e.message || '请稍后重试';
      if (isActiveView()) render();
      handleLoadError(e);
    }
  }


  function momentCardHtml(moment) {
    const images = (moment.images && moment.images.length)
      ? '<div class="moment-images cols-' + Math.min(moment.images.length, 3) + '">' +
          moment.images.map((image) => image.url
            ? '<div class="moment-img" data-action="preview-image" data-url="' + esc(image.url) + '">' +
              '<img src="' + esc(image.url) + '" alt=""></div>'
            : '<div class="moment-img" style="background:' + image.grad + '">' + (image.emoji || '🖼️') + '</div>'
          ).join('') +
        '</div>'
      : '';
    const likes = moment.likes.length
      ? '<div class="moment-likes">❤️ ' + moment.likes.map((name) => esc(name)).join('、') + '</div>'
      : '';
    const topComments = moment.comments.filter((comment) => !comment.parentId);
    const repliesFor = (rootId) => moment.comments.filter((comment) => comment.parentId === String(rootId));
    const commentRow = (comment, parentId, isReply) => {
      const replyName = isReply
        ? (comment.replyToName || (moment.comments.find((item) => item.userId === comment.replyToUserId) || {}).name || '')
        : '';
      const canDelete = String(comment.userId) === String(getMe().id)
        || String(moment.author.id) === String(getMe().id);
      return '<div class="moment-comment ' + (isReply ? 'reply' : '') + '">' +
        '<div class="comment-body"><span class="cname">' + esc(comment.name) + '</span>' +
        (replyName ? '<span class="reply-to"> 回复 ' + esc(replyName) + '</span>' : '') +
        '：' + esc(comment.text) + '</div>' +
        '<button class="comment-reply" data-action="reply-comment" data-moment="' + moment.id +
        '" data-parent="' + esc(parentId) + '" data-user="' + esc(comment.userId) +
        '" data-name="' + esc(comment.name) + '">回复</button>' +
        (canDelete ? '<button class="comment-delete" data-action="delete-comment" data-moment="' +
          moment.id + '" data-comment="' + esc(comment.id) + '">删除</button>' : '') +
        '</div>';
    };
    const comments = topComments.length
      ? '<div class="moment-comments">' + topComments.map((comment) => {
          const replies = repliesFor(comment.id);
          return '<div class="comment-thread">' + commentRow(comment, comment.id, false) +
            replies.map((reply) => commentRow(reply, comment.id, true)).join('') + '</div>';
        }).join('') + '</div>'
      : '';
    const commentForm = '<form class="moment-comment-form hidden" id="commentForm_' + moment.id + '">' +
      '<div class="comment-reply-hint hidden" id="replyHint_' + moment.id + '">' +
        '<span class="reply-target"></span>' +
        '<button type="button" data-action="cancel-reply" data-moment="' + moment.id + '">取消</button></div>' +
      '<input name="content" maxlength="500" placeholder="写评论…" autocomplete="off">' +
      '<button type="submit" class="btn-primary sm">发送</button></form>';
    const isMine = String(moment.author.id) === String(getMe().id);
    return '<article class="moment-card">' +
      '<div class="moment-head">' + avatarHtml(moment.author, 'sm') +
        '<div><div class="moment-name">' + esc(moment.author.name) + '</div><div class="moment-time">' + esc(moment.time) + '</div></div></div>' +
      '<div class="moment-text">' + esc(moment.text).replace(/\n/g, '<br>') + '</div>' +
      images +
      '<div class="moment-bar">' +
        '<button class="moment-btn ' + (moment.liked ? 'active' : '') + '" data-action="like-moment" data-moment="' + moment.id + '">❤️ ' + (moment.likes.length || '') + '</button>' +
        '<button class="moment-btn" data-action="comment-moment" data-moment="' + moment.id + '">💬 评论</button>' +
        (isMine
          ? '<button class="moment-btn" data-action="delete-moment" data-moment="' + moment.id + '">删除</button>'
          : '<button class="moment-btn" data-action="report-moment" data-moment="' + moment.id + '">举报</button>') +
      '</div>' + likes + comments + commentForm +
    '</article>';
  }

  function momentsViewHtml() {
    const list = momentSearchActive ? momentSearchResults : momentFeed;
    const feed = (!momentSearchActive && !momentsLoaded)
      ? '<div class="empty" style="padding:28px">加载中…</div>'
      : (!momentSearchActive && momentsLoadError)
        ? '<div class="empty" style="padding:36px"><div class="empty-icon">⚠️</div>朋友圈加载失败' +
          '<div style="margin-top:8px;color:var(--muted);font-size:12px">' + esc(momentsLoadError) + '</div>' +
          '<button class="btn-soft" data-action="reload-moments" style="margin-top:12px">重新加载</button></div>'
        : (list.length
            ? list.map(momentCardHtml).join('')
            : '<div class="empty" style="padding:36px"><div class="empty-icon">🌤️</div>' +
              (momentSearchActive ? '没有找到相关动态' : '还没有动态，发布第一条吧') + '</div>');
    const loadMore = !momentSearchActive && momentsCursor
      ? '<div style="text-align:center;padding:12px"><button class="btn-soft" data-action="load-more-moments">加载更多</button></div>'
      : '';
    const imagePreviews = momentImageUrls.length
      ? '<div class="moment-upload-grid">' + momentImageUrls.map((url, index) =>
          '<div class="moment-upload-item"><img src="' + esc(url) + '" alt="">' +
          '<button type="button" data-action="remove-moment-image" data-index="' + index + '">×</button></div>'
        ).join('') + '</div>'
      : '';
    return '<div class="moments-view">' +
      '<header class="chat-head"><div class="who"><div class="who-text"><div class="who-name">朋友圈</div>' +
        '<div class="who-sub">好友动态 · 真实数据</div></div></div>' +
        '<div class="chat-actions"><button class="icon-btn" data-action="scroll-publish" title="发布"><svg><use href="#i-edit"/></svg></button></div></header>' +
      '<div class="moments-scroll"><div class="moments-inner">' +
        '<form class="moment-search-form" id="momentSearchForm">' +
          '<input name="q" maxlength="100" value="' + esc(momentSearchQuery) + '" placeholder="搜索朋友圈内容">' +
          '<button class="btn-soft" type="submit">搜索</button>' +
          (momentSearchActive ? '<button class="btn-soft" type="button" data-action="clear-moment-search">清除</button>' : '') +
        '</form>' +
        '<form class="publish-card" id="momentForm">' + avatarHtml(getMe(), 'sm') +
          '<div class="publish-body"><textarea id="momentInput" placeholder="这一刻的想法…"></textarea>' +
            imagePreviews +
            '<div class="publish-actions">' +
              '<label class="btn-soft sm" for="momentImageInput">添加图片</label>' +
              '<input id="momentImageInput" class="hidden" type="file" accept=".jpg,.jpeg,.png,.webp,.gif" multiple>' +
              '<select id="momentVisibility" style="border:1px solid var(--line);background:var(--panel-2);color:var(--text);border-radius:9px;padding:6px 8px;font-size:12px">' +
                '<option value="FRIENDS"' + (momentVisibility === 'FRIENDS' ? ' selected' : '') + '>好友可见</option>' +
                '<option value="PUBLIC"' + (momentVisibility === 'PUBLIC' ? ' selected' : '') + '>公开</option>' +
                '<option value="PRIVATE"' + (momentVisibility === 'PRIVATE' ? ' selected' : '') + '>仅自己</option>' +
                '<option value="PARTIAL"' + (momentVisibility === 'PARTIAL' ? ' selected' : '') + '>部分好友可见</option>' +
              '</select>' +
              '<span class="publish-hint">' + (momentUploading ? '图片上传中…' : '最多 9 张 · 单张 5MB') + '</span>' +
              '<button class="btn-primary sm" type="submit"' + (momentUploading ? ' disabled' : '') + '>发布</button></div>' +
            '<div id="momentPartialAudience" class="moment-audience' +
              (momentVisibility === 'PARTIAL' ? '' : ' hidden') + '">' +
              (getFriends().length ? getFriends().map((friend) =>
                '<label class="check-row"><input type="checkbox" name="momentAudience" value="' +
                  friend.id + '"' + (momentAudienceIds.has(String(friend.id)) ? ' checked' : '') +
                  '><span class="name">' + esc(friend.name) + '</span></label>').join('')
                : '<div class="kb-hint">还没有好友，无法选择部分可见</div>') +
            '</div></div>' +
        '</form>' +
        feed + loadMore +
      '</div></div></div>';
  }


  /* ---------------- 朋友圈 ---------------- */
  async function uploadMomentImages(input) {
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    const remaining = 9 - momentImageUrls.length;
    if (remaining <= 0) {
      showToast('最多只能上传 9 张图片');
      return;
    }
    momentUploading = true;
    render();
    try {
      for (const file of files.slice(0, remaining)) {
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
          showToast('仅支持 JPG / PNG / WEBP / GIF');
          continue;
        }
        if (file.size > 5 * 1024 * 1024) {
          showToast('单张图片不能超过 5MB');
          continue;
        }
        const form = new FormData();
        form.append('file', file);
        form.append('purpose', 'MOMENT_IMAGE');
        const uploaded = await window.HCApi.request('/files/upload', {
          method: 'POST', body: form
        });
        momentImageUrls.push(new URL(uploaded.url, window.location.origin).href);
        render();
      }
    } catch (e) {
      handleLoadError(e);
    } finally {
      momentUploading = false;
      render();
    }
  }

  function removeMomentImage(index) {
    if (index >= 0 && index < momentImageUrls.length) {
      momentImageUrls.splice(index, 1);
      render();
    }
  }

  async function publishMoment() {
    const text = momentDraft.trim();
    if (!text && !momentImageUrls.length) {
      showToast('写点什么或添加图片再发布吧');
      return;
    }
    if (momentUploading) {
      showToast('图片还在上传，请稍候');
      return;
    }
    const visibility = momentVisibility || 'FRIENDS';
    if (visibility === 'PARTIAL' && !momentAudienceIds.size) {
      showToast('部分可见需要选择至少一位好友');
      return;
    }
    try {
      await window.HCApi.request('/moments', {
        method: 'POST',
        body: {
          content: text,
          visibility,
          images: momentImageUrls.slice(),
          visibleUserIds: visibility === 'PARTIAL' ? Array.from(momentAudienceIds) : []
        }
      });
      momentDraft = '';
      momentImageUrls = [];
      momentAudienceIds = new Set();
      momentVisibility = 'FRIENDS';
      await refreshMoments();
      render();
      showToast('已发布到朋友圈');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function searchMoments(keyword) {
    const query = String(keyword || '').trim();
    if (!query) {
      momentSearchActive = false;
      momentSearchResults = [];
      momentSearchQuery = '';
      render();
      return;
    }
    try {
      const data = await window.HCApi.request('/moments/search?q=' +
        encodeURIComponent(query) + '&limit=30');
      momentSearchQuery = query;
      momentSearchResults = (data.moments || []).map(mapMoment);
      momentSearchActive = true;
      render();
    } catch (e) {
      handleLoadError(e);
    }
  }

  function clearMomentSearch() {
    momentSearchActive = false;
    momentSearchResults = [];
    momentSearchQuery = '';
    render();
  }

  async function openMomentReports() {
    try {
      const reports = await window.HCApi.request('/moments/reports?status=0&limit=100');
      const rows = (reports || []).length
        ? reports.map((report) =>
            '<div class="favorite-row"><div class="favorite-main">' +
              '<div class="favorite-meta">举报人 ' +
                esc((report.reporter && (report.reporter.nickname || report.reporter.username)) || '用户') +
                ' · 作者 ' + esc((report.author && (report.author.nickname || report.author.username)) || '用户') +
                ' · ' + esc(formatListTime(report.createdAt)) + '</div>' +
              '<div class="favorite-text">' + esc(report.content || '[图片动态]') + '</div>' +
              '<div class="kb-hint">原因：' + esc(report.reason || '') + '</div>' +
            '</div><div class="member-actions">' +
              '<button class="btn-soft" data-action="handle-moment-report" data-report="' + report.id +
                '" data-decision="DISMISS">忽略</button>' +
              '<button class="btn-soft danger" data-action="handle-moment-report" data-report="' + report.id +
                '" data-decision="DELETE">删除动态</button>' +
            '</div></div>').join('')
        : '<div class="empty" style="padding:18px">暂无待处理举报</div>';
      showModal('<h3>朋友圈举报审核</h3><div class="favorite-list">' + rows + '</div>' +
        '<div class="modal-actions"><button class="btn-soft" data-action="modal-close">关闭</button></div>');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function handleMomentReport(reportId, decision) {
    if (decision === 'DELETE' && !confirm('确认删除被举报的动态？')) return;
    try {
      await window.HCApi.request('/moments/reports/' + reportId + '/handle', {
        method: 'POST', body: { action: decision }
      });
      showToast(decision === 'DELETE' ? '动态已删除' : '举报已忽略');
      await refreshMoments();
      await openMomentReports();
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function reportMoment(id) {
    const reason = prompt('举报原因', '不良内容');
    if (reason === null) return;
    const text = reason.trim();
    if (!text) {
      showToast('请填写举报原因');
      return;
    }
    try {
      await window.HCApi.request('/moments/' + id + '/report', {
        method: 'POST', body: { reason: text }
      });
      showToast('举报已提交');
    } catch (e) {
      showToast(e.message || '举报失败');
    }
  }

  function findMomentById(id) {
    return momentFeed.find((item) => String(item.id) === String(id))
      || momentSearchResults.find((item) => String(item.id) === String(id))
      || null;
  }

  async function toggleMomentLike(id) {
    const moment = findMomentById(id);
    if (!moment) return;
    try {
      const result = await window.HCApi.request('/moments/' + id + '/like', { method: 'POST' });
      moment.liked = Boolean(result.liked);
      moment.likeCount = Number(result.likeCount || 0);
      if (moment.liked) {
        if (!moment.likes.includes(getMe().name)) moment.likes.push(getMe().name);
      } else {
        moment.likes = moment.likes.filter((name) => name !== getMe().name);
      }
      render();
    } catch (e) {
      handleLoadError(e);
    }
  }

  function focusCommentInput(momentId) {
    const form = $('#commentForm_' + momentId);
    if (!form) return;
    form.classList.remove('hidden');
    resetMomentReply(momentId);
    const input = form.querySelector('input[name="content"]');
    if (input) {
      input.focus();
      form.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  function startMomentReply(momentId, parentId, userId, name) {
    const form = $('#commentForm_' + momentId);
    if (!form) return;
    form.classList.remove('hidden');
    form.dataset.parentId = parentId || '';
    form.dataset.replyToUserId = userId || '';
    form.dataset.replyToName = name || '';
    const hint = $('#replyHint_' + momentId);
    if (hint) {
      const target = hint.querySelector('.reply-target');
      if (target) target.textContent = '回复 ' + name;
      hint.classList.remove('hidden');
    }
    const input = form.querySelector('input[name="content"]');
    if (input) {
      input.placeholder = '回复 ' + name + '…';
      input.focus();
    }
    form.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function resetMomentReply(momentId) {
    const form = $('#commentForm_' + momentId);
    if (!form) return;
    delete form.dataset.parentId;
    delete form.dataset.replyToUserId;
    delete form.dataset.replyToName;
    const hint = $('#replyHint_' + momentId);
    if (hint) hint.classList.add('hidden');
    const input = form.querySelector('input[name="content"]');
    if (input) input.placeholder = '写评论…';
  }

  function cancelMomentReply(momentId) {
    resetMomentReply(momentId);
    const form = $('#commentForm_' + momentId);
    if (form) form.classList.add('hidden');
  }

  async function submitMomentComment(form) {
    const momentId = form.id.replace('commentForm_', '');
    const input = form.querySelector('input[name="content"]');
    const content = input ? input.value.trim() : '';
    if (!content) {
      showToast('请输入评论内容');
      return;
    }
    const body = { content };
    const wasReply = Boolean(form.dataset.parentId);
    // Snowflake ID 超出 Number 安全整数范围，必须按字符串提交
    if (form.dataset.parentId) body.parentId = form.dataset.parentId;
    if (form.dataset.replyToUserId) body.replyToUserId = form.dataset.replyToUserId;
    try {
      await window.HCApi.request('/moments/' + momentId + '/comments', {
        method: 'POST', body
      });
      form.reset();
      cancelMomentReply(momentId);
      await refreshMoments();
      showToast(wasReply ? '回复已发布' : '评论已发布');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteMomentComment(momentId, commentId) {
    const moment = findMomentById(momentId);
    const comment = moment && (moment.comments || []).find(
      (item) => String(item.id) === String(commentId));
    if (!comment) return;
    const topLevel = !comment.parentId;
    if (!confirm(topLevel ? '删除这条评论及其回复？' : '删除这条回复？')) return;
    try {
      await window.HCApi.request(
        '/moments/' + momentId + '/comments/' + commentId, { method: 'DELETE' });
      await refreshMoments();
      showToast('评论已删除');
    } catch (e) {
      handleLoadError(e);
    }
  }

  async function deleteMoment(id) {
    if (!confirm('确定删除这条朋友圈吗？')) return;
    try {
      await window.HCApi.request('/moments/' + id, { method: 'DELETE' });
      momentSearchResults = momentSearchResults.filter((item) => String(item.id) !== String(id));
      await refreshMoments();
      showToast('已删除');
    } catch (e) {
      handleLoadError(e);
    }
  }


  return {
    viewHtml: momentsViewHtml,
    refresh: refreshMoments,
    loadMore: () => refreshMoments(true),
    uploadImages: uploadMomentImages,
    removeImage: removeMomentImage,
    publish: publishMoment,
    search: searchMoments,
    searchFromForm: (form) => {
      const query = new FormData(form).get('q');
      return searchMoments(query);
    },
    clearSearch: clearMomentSearch,
    openReports: openMomentReports,
    handleReport: handleMomentReport,
    report: reportMoment,
    toggleLike: toggleMomentLike,
    focusComment: focusCommentInput,
    startReply: startMomentReply,
    cancelReply: cancelMomentReply,
    submitComment: submitMomentComment,
    deleteComment: deleteMomentComment,
    delete: deleteMoment,
    setDraft,
    setVisibility,
    toggleAudience,
    restoreDraft,
    resetFeed,
    reset
  };
}
