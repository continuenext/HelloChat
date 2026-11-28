<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useMomentsStore } from '@/features/moments/stores/moments'
import { useAuthStore } from '@/features/auth/stores/auth'
import { friends as fetchFriends } from '@/features/contacts/api'
import AppIcon from '@/shared/ui/AppIcon.vue'
import type { Moment, MomentComment } from '@/features/moments/types'

const moments = useMomentsStore()
const auth = useAuthStore()
const draft = ref('')
const visibility = ref('FRIENDS')
const commentDrafts = reactive<Record<string, string>>({})
const replyTargets = reactive<Record<string, MomentComment | null>>({})
const previewImage = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const searchQuery = ref('')
const friends = ref<Array<{ userId: string; username: string; nickname?: string; remark?: string }>>([])
const audience = ref<Set<string>>(new Set())
const reportsOpen = ref(false)

const meId = computed(() => String(auth.profile?.id || ''))
const canLoadMore = computed(() => Boolean(moments.nextBeforeId))
const visibleList = computed(() => moments.searchActive ? moments.searchResults : moments.moments)

function authorName(author: { nickname?: string; username: string }) {
  return author.nickname || author.username
}

function formatTime(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function isMine(moment: Moment) {
  return String(moment.author.id) === meId.value
}

function isCommentMine(comment: MomentComment) {
  return String(comment.author.id) === meId.value
}

function imageCols(moment: Moment) {
  return `cols-${Math.min(3, Math.max(1, moment.images.length))}`
}

async function chooseImages(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  for (const file of files) {
    try {
      await moments.uploadImage(file)
    } catch (e) {
      window.alert(e instanceof Error ? e.message : '图片上传失败')
      break
    }
  }
}

async function publish() {
  try {
    if (visibility.value === 'PARTIAL' && !audience.value.size) {
      window.alert('部分可见需要选择至少一位好友')
      return
    }
    await moments.publish(draft.value, visibility.value, Array.from(audience.value))
    draft.value = ''
    visibility.value = 'FRIENDS'
    audience.value = new Set()
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '发布失败')
  }
}

function toggleAudience(id: string) {
  const next = new Set(audience.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  audience.value = next
}

function friendName(friend: { nickname?: string; username: string; remark?: string }) {
  return friend.remark || friend.nickname || friend.username
}

async function search() {
  try {
    await moments.search(searchQuery.value)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '搜索失败')
  }
}

async function clearSearch() {
  searchQuery.value = ''
  moments.searchActive = false
  moments.searchResults = []
  await moments.loadFeed()
}

async function openReports() {
  reportsOpen.value = true
  await moments.loadReports().catch(() => null)
}

async function handleReport(item: { id: string; momentId: string; reason: string; status: number }, action: 'DISMISS' | 'DELETE') {
  if (action === 'DELETE' && !window.confirm('确认删除被举报的动态？')) return
  try {
    await moments.handleReport(item as Parameters<typeof moments.handleReport>[0], action)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '处理失败')
  }
}

async function report(moment: Moment) {
  const reason = window.prompt('举报原因', '')
  if (!reason || !reason.trim()) return
  try {
    await moments.report(moment, reason.trim())
    window.alert('已提交举报')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '举报失败')
  }
}

onMounted(async () => {
  await moments.loadFeed()
  fetchFriends().then((list) => { friends.value = list }).catch(() => null)
})

async function like(moment: Moment) {
  try {
    await moments.toggleLike(moment)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '操作失败')
  }
}

function startComment(moment: Moment) {
  commentDrafts[moment.id] = commentDrafts[moment.id] || ''
  replyTargets[moment.id] = null
}

function startReply(moment: Moment, comment: MomentComment) {
  replyTargets[moment.id] = comment
  commentDrafts[moment.id] = `@${authorName(comment.author)} `
}

async function submitComment(moment: Moment) {
  const content = (commentDrafts[moment.id] || '').trim()
  if (!content) return
  try {
    await moments.addComment(moment, content, replyTargets[moment.id] || undefined)
    commentDrafts[moment.id] = ''
    replyTargets[moment.id] = null
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '评论失败')
  }
}

async function removeMoment(moment: Moment) {
  if (!window.confirm('删除这条动态？')) return
  try {
    await moments.removeMoment(moment)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}

async function removeComment(moment: Moment, comment: MomentComment) {
  if (!window.confirm('删除这条评论？')) return
  try {
    await moments.removeComment(moment, comment)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}

onMounted(() => moments.loadFeed())
</script>

<template>
  <section class="moments-view">
    <header class="chat-head">
      <div class="who">
        <div class="who-text">
          <div class="who-name">朋友圈</div>
          <div class="who-sub">好友动态 · Vue 重构版</div>
        </div>
      </div>
      <div class="chat-actions moment-search">
        <input v-model="searchQuery" placeholder="搜索朋友圈" @keyup.enter="search">
        <button class="btn-soft sm" @click="search">搜索</button>
        <button v-if="moments.searchActive" class="btn-soft sm" @click="clearSearch">清除</button>
        <button v-if="auth.profile?.role === 'ADMIN'" class="btn-soft sm" @click="openReports">举报审核</button>
        <button class="icon-btn" title="刷新" @click="moments.loadFeed()"><AppIcon name="compass" /></button>
      </div>
    </header>

    <div class="moments-scroll">
      <div class="moments-inner">
        <div class="publish-card">
          <span class="moment-avatar">{{ (auth.displayName || '我').slice(0, 1) }}</span>
          <div class="publish-body">
            <textarea v-model="draft" maxlength="2000" placeholder="这一刻的想法…" />
            <div v-if="moments.images.length" class="moment-upload-grid">
              <div v-for="(url, index) in moments.images" :key="url" class="moment-upload-item">
                <img :src="url" alt="">
                <button type="button" @click="moments.removeImage(index)">×</button>
              </div>
            </div>
            <div class="publish-actions">
              <button type="button" class="btn-soft sm" :disabled="moments.uploading"
                      @click="fileInput?.click()">
                {{ moments.uploading ? '上传中…' : '添加图片' }}
              </button>
              <input ref="fileInput" class="hidden" type="file" accept=".jpg,.jpeg,.png,.webp,.gif"
                     multiple @change="chooseImages">
              <select v-model="visibility" class="moment-visibility">
                <option value="FRIENDS">好友可见</option>
                <option value="PUBLIC">公开</option>
                <option value="PRIVATE">仅自己</option>
              </select>
              <span class="publish-hint">最多 9 张 · 单张 5MB</span>
              <button class="btn-primary sm" :disabled="moments.publishing || moments.uploading" @click="publish">
                {{ moments.publishing ? '发布中…' : '发布' }}
              </button>
            </div>
          </div>
        </div>

        <div v-if="moments.loading" class="vue-empty">加载动态…</div>
        <div v-else-if="moments.error" class="vue-empty error">{{ moments.error }}</div>
        <div v-else-if="!visibleList.length" class="vue-empty">{{ moments.searchActive ? '没有找到相关动态' : '还没有动态，发布第一条吧' }}</div>

        <article v-for="moment in visibleList" :key="moment.id" class="moment-card">
          <div class="moment-head">
            <span class="moment-avatar">{{ authorName(moment.author).slice(0, 1) }}</span>
            <div>
              <div class="moment-name">{{ authorName(moment.author) }}</div>
              <div class="moment-time">{{ formatTime(moment.createdAt) }}</div>
            </div>
          </div>
          <div v-if="moment.content" class="moment-text">{{ moment.content }}</div>
          <div v-if="moment.images.length" class="moment-images" :class="imageCols(moment)">
            <button v-for="url in moment.images" :key="url" type="button" class="moment-img"
                    @click="previewImage = url">
              <img :src="url" alt="朋友圈图片" loading="lazy">
            </button>
          </div>
          <div class="moment-bar">
            <button class="moment-btn" :class="{ active: moment.likedByMe }" @click="like(moment)">
              ❤️ {{ moment.likeCount || '' }}
            </button>
            <button class="moment-btn" @click="startComment(moment)">💬 评论</button>
            <button v-if="isMine(moment)" class="moment-btn" @click="removeMoment(moment)">删除</button>
            <button v-else class="moment-btn" @click="report(moment)">举报</button>
          </div>
          <div v-if="moment.likeUserNames.length" class="moment-likes">
            ❤️ {{ moment.likeUserNames.join('、') }}
          </div>
          <div v-if="moment.comments.length" class="moment-comments">
            <div v-for="comment in moment.comments" :key="comment.id" class="moment-comment"
                 :class="{ reply: comment.parentId }">
              <span>
                <span class="cname">{{ authorName(comment.author) }}</span>
                <template v-if="comment.replyToName"> 回复 <span class="reply-to">{{ comment.replyToName }}</span></template>
                ：{{ comment.content }}
              </span>
              <span class="comment-actions">
                <button @click="startReply(moment, comment)">回复</button>
                <button v-if="isCommentMine(comment)" @click="removeComment(moment, comment)">删除</button>
              </span>
            </div>
          </div>
          <div class="moment-comment-form">
            <input v-model="commentDrafts[moment.id]" maxlength="500"
                   :placeholder="replyTargets[moment.id] ? '回复 ' + authorName(replyTargets[moment.id]!.author) : '写评论…'"
                   @keydown.enter.prevent="submitComment(moment)">
            <button class="btn-soft sm" @click="submitComment(moment)">发送</button>
          </div>
        </article>

        <div v-if="canLoadMore" class="load-more">
          <button class="btn-soft" :disabled="moments.loadingMore" @click="moments.loadFeed(false)">
            {{ moments.loadingMore ? '加载中…' : '加载更多' }}
          </button>
        </div>
      </div>
    </div>

    <div v-if="reportsOpen" class="kb-modal-overlay" @click.self="reportsOpen = false">
      <div class="kb-modal">
        <header><h3>朋友圈举报审核</h3><button @click="reportsOpen = false">×</button></header>
        <div v-if="!moments.reports.length" class="vue-empty">暂无待处理举报</div>
        <div v-for="item in moments.reports" :key="item.id" class="report-row">
          <div class="report-main">
            <div class="report-meta">
              举报人 {{ item.reporter?.nickname || item.reporter?.username || '用户' }} ·
              作者 {{ item.author?.nickname || item.author?.username || '用户' }}
            </div>
            <div class="report-content">{{ item.content || '[图片动态]' }}</div>
            <div class="report-reason">原因：{{ item.reason }}</div>
          </div>
          <div class="report-actions">
            <button class="btn-soft sm" @click="handleReport(item, 'DISMISS')">忽略</button>
            <button class="btn-soft sm danger" @click="handleReport(item, 'DELETE')">删除</button>
          </div>
        </div>
      </div>
    </div>
    <div v-if="previewImage" class="image-preview" @click="previewImage = ''">
      <img :src="previewImage" alt="预览">
      <button type="button" @click.stop="previewImage = ''">×</button>
    </div>
  </section>
</template>

<style scoped>
.moment-avatar {
  width: 38px; height: 38px; border-radius: 12px; flex: none;
  display: grid; place-items: center; color: #fff; font-weight: 700;
  background: linear-gradient(135deg, #7aa2ff, #a78bfa);
}
.moment-visibility {
  border: 1px solid var(--line); background: var(--panel-2); color: var(--text);
  border-radius: 9px; padding: 6px 8px; font-size: 12px;
}
.moment-img { padding: 0; border: 0; background: none; cursor: zoom-in; overflow: hidden; border-radius: 10px; }
.comment-actions { display: none; gap: 6px; margin-left: auto; flex: none; }
.moment-comment:hover .comment-actions { display: flex; }
.comment-actions button { border: 0; background: transparent; color: var(--muted); font-size: 11px; cursor: pointer; }
.comment-actions button:hover { color: var(--primary); }
.load-more { text-align: center; padding: 12px; }
.moment-search { display: flex; align-items: center; gap: 5px; }
.moment-search input { width: 150px; padding: 7px 9px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel-2); color: var(--text); font-size: 12px; }
.moment-audience { max-height: 150px; overflow-y: auto; border: 1px solid var(--line); border-radius: 9px; padding: 8px; margin-bottom: 10px; }
.moment-audience label { display: flex; align-items: center; gap: 7px; padding: 4px; font-size: 12px; }
.moment-audience input { accent-color: var(--primary); }
@media (max-width: 900px) { .moment-search input { width: 110px; } }
.image-preview {
  position: fixed; inset: 0; z-index: 120; background: rgba(8, 12, 20, .82);
  display: grid; place-items: center; padding: 24px;
}
.image-preview img { max-width: 92vw; max-height: 86vh; border-radius: 12px; }
.image-preview button {
  position: fixed; top: 18px; right: 22px; width: 38px; height: 38px;
  border: 0; border-radius: 50%; background: rgba(255,255,255,.16); color: #fff;
  font-size: 22px; cursor: pointer;
}
</style>
