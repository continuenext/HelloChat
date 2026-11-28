<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useAiStore } from '@/features/ai/stores/ai'
import AiMessageItem from '@/features/ai/components/AiMessageItem.vue'
import AppIcon from '@/shared/ui/AppIcon.vue'
import type { AiMessage } from '@/features/ai/types'
import ScopePicker from '@/features/ai/ScopePicker.vue'
import AiSettings from '@/features/ai/AiSettings.vue'

const ai = useAiStore()
const draft = ref('')
const search = ref('')
const messagesBox = ref<HTMLElement | null>(null)
const scopeOpen = ref(false)
const scopePickerOpen = ref(false)
const settingsOpen = ref(false)
const mobileChatOpen = ref(false)

const filtered = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) return ai.conversations
  return ai.conversations.filter((item) => (item.title || '').toLowerCase().includes(keyword))
})
const lastAssistant = computed(() => ai.lastAssistantIndex())

function scrollToBottom() {
  nextTick(() => {
    const box = messagesBox.value
    if (box) box.scrollTop = box.scrollHeight
  })
}

async function selectConversation(id: string) {
  mobileChatOpen.value = true
  await ai.openConversation(id)
  scrollToBottom()
}

async function newConversation() {
  await ai.createConversation()
  mobileChatOpen.value = true
  draft.value = ''
}

async function rename(item: { id: string; title: string }) {
  const title = window.prompt('重命名对话', item.title || '新对话')
  if (!title || !title.trim() || title.trim() === item.title) return
  try {
    await ai.rename(item.id, title.trim())
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '重命名失败')
  }
}

async function remove(item: { id: string; title: string }) {
  if (!window.confirm(`删除对话「${item.title || '新对话'}」及其历史消息？`)) return
  try {
    await ai.remove(item.id)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}

async function send() {
  const text = draft.value.trim()
  if (!text || ai.streaming || ai.regenerating) return
  draft.value = ''
  scrollToBottom()
  await ai.send(text)
  scrollToBottom()
}

function suggestion(text: string) {
  draft.value = text
}

async function sendFeedback(message: AiMessage, value: string) {
  await ai.feedback(message, value)
}

async function regenerate(message: AiMessage) {
  await ai.regenerate(message)
}

watch(() => ai.messages.length, scrollToBottom)
onMounted(async () => {
  await ai.loadConversations()
  scrollToBottom()
})
</script>

<template>
  <section class="vue-ai" :class="{ 'mobile-chat-open': mobileChatOpen }">
    <aside class="ai-sidebar">
      <header class="ai-side-head">
        <div>
          <h1>AI 助手</h1>
          <p>多会话 · 知识库 RAG</p>
        </div>
        <button class="btn-soft" title="新建对话" @click="newConversation">＋</button>
      </header>
      <div class="search-box">
        <AppIcon name="search" />
        <input v-model="search" placeholder="搜索对话">
      </div>
      <div class="ai-conv-list">
        <div v-if="ai.loading" class="vue-empty">加载中…</div>
        <div v-for="item in filtered" :key="item.id" class="ai-conv-row"
             :class="{ active: String(item.id) === String(ai.activeId) }"
             @click="selectConversation(item.id)">
          <span class="ai-conv-icon">✦</span>
          <span class="ai-conv-main">
            <span class="ai-conv-title">{{ item.title || '新对话' }}</span>
            <span class="ai-conv-preview">{{ item.preview || '暂无消息' }}</span>
          </span>
          <span class="ai-conv-actions" @click.stop>
            <button title="重命名" @click="rename(item)">✎</button>
            <button title="删除" @click="remove(item)">×</button>
          </span>
        </div>
        <div v-if="!ai.loading && !filtered.length" class="vue-empty">还没有对话</div>
      </div>
    </aside>

    <main class="ai-main">
      <header class="ai-main-head">
        <button class="icon-btn mobile-back" aria-label="返回会话列表" @click="mobileChatOpen = false">‹</button>
        <div class="ai-main-title">
          <h2>{{ ai.activeTitle }}</h2>
          <button class="ai-scope-chip" @click="scopeOpen = !scopeOpen">
            <AppIcon name="book" />
            <span class="ai-scope-label">{{ ai.scopeLabel }}</span>
            <span class="ai-scope-edit">⌄</span>
          </button>
          <div v-if="scopeOpen" class="ai-scope-pop">
            <strong>当前知识库范围</strong>
            <p>{{ ai.scopeLabel }}</p>
            <p class="ai-scope-hint">选择一个知识库或目录作为本次对话的检索范围。</p>
            <button class="btn-soft" @click="scopeOpen = false; scopePickerOpen = true">修改范围</button>
          </div>
        </div>
        <button class="btn-soft sm" @click="settingsOpen = true">设置</button>
      </header>

      <div ref="messagesBox" class="ai-messages">
        <div v-if="ai.messagesLoading" class="vue-empty">加载消息…</div>
        <button v-if="ai.hasEarlier" class="ai-load-older btn-soft" :disabled="ai.messagesLoading"
                @click="ai.loadEarlier().then(scrollToBottom)">
          {{ ai.messagesLoading ? '加载中…' : '加载更早消息' }}
        </button>
        <div v-if="!ai.messages.length && !ai.messagesLoading" class="ai-empty">
          <div class="ai-empty-icon">✦</div>
          <h3>开始一个新的对话</h3>
          <p>可以问知识库里的资料，也可以让 AI 帮你整理和润色。</p>
          <div class="ai-suggestions">
            <button type="button" class="ai-suggestion" @click="suggestion('帮我整理一份 408 考研的复习计划')">整理 408 复习计划</button>
            <button type="button" class="ai-suggestion" @click="suggestion('用三句话介绍 HelloChat 的架构')">介绍 HelloChat 架构</button>
            <button type="button" class="ai-suggestion" @click="suggestion('帮我把下面这段聊天整理成会议纪要：')">整理会议纪要</button>
          </div>
        </div>
        <AiMessageItem v-for="(message, index) in ai.messages" :key="message.id" :message="message"
                       :is-last-assistant="index === lastAssistant" :regenerating="ai.regenerating"
                       @feedback="sendFeedback" @regenerate="regenerate" />
        <div v-if="ai.error" class="ai-error">{{ ai.error }}</div>
      </div>

      <div class="ai-composer">
        <div class="composer-box">
          <textarea v-model="draft" rows="1" maxlength="4000"
                    :disabled="ai.streaming || ai.regenerating"
                    :placeholder="ai.streaming ? 'AI 正在回答…' : '输入问题，Enter 发送 · Shift+Enter 换行'"
                    @keydown.enter.exact.prevent="send" />
          <button v-if="ai.streaming" class="send-btn stop-btn" title="停止生成" @click="ai.stop">
            <span class="stop-square" />
          </button>
          <button v-else class="send-btn" :disabled="ai.regenerating || !draft.trim()" title="发送" @click="send">
            <AppIcon name="send" />
          </button>
        </div>
        <div class="ai-composer-hint">AI 回答仅供参考 · 可在上方范围按钮中调整知识库</div>
      </div>
    </main>
    <AiSettings v-if="settingsOpen" @close="settingsOpen = false" />
    <ScopePicker v-if="scopePickerOpen && ai.activeId" :session-id="ai.activeId" :current="ai.scope"
                 @close="scopePickerOpen = false"
                 @saved="ai.loadScope()" />
  </section>
</template>

<style scoped>
.vue-ai { display: grid; grid-template-columns: 300px minmax(0, 1fr); height: 100vh; min-width: 0; }
.ai-sidebar { display: flex; flex-direction: column; min-width: 0; border-right: 1px solid var(--line); background: var(--panel); }
.ai-side-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 18px 16px 10px; }
.ai-side-head h1 { margin: 0; font-size: 17px; }
.ai-side-head p { margin: 4px 0 0; font-size: 11px; color: var(--muted); }
.ai-sidebar .search-box { margin: 0 12px 8px; width: auto; }
.ai-conv-list { flex: 1; overflow-y: auto; padding: 0 8px 12px; }
.ai-conv-row { display: flex; align-items: center; gap: 9px; padding: 9px 8px; border-radius: 10px; cursor: pointer; }
.ai-conv-row:hover { background: var(--panel-2); }
.ai-conv-row.active { background: rgba(79, 124, 255, .1); }
.ai-conv-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
.ai-conv-title { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ai-conv-preview { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ai-conv-actions { display: none; gap: 2px; flex: none; }
.ai-conv-row:hover .ai-conv-actions { display: flex; }
.ai-conv-actions button { border: 0; background: transparent; color: var(--muted); cursor: pointer; border-radius: 5px; width: 20px; height: 20px; }
.ai-conv-actions button:hover { background: var(--panel-3); color: var(--text); }
.ai-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--bg); }
.ai-main-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 15px 22px; background: var(--panel); border-bottom: 1px solid var(--line); }
.ai-main-title { display: flex; align-items: center; gap: 12px; min-width: 0; position: relative; }
.ai-main-title h2 { margin: 0; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ai-scope-chip { display: flex; align-items: center; gap: 5px; max-width: 360px; border: 1px solid var(--line); background: var(--panel-2); color: var(--muted); border-radius: 999px; padding: 5px 9px; font-size: 11px; cursor: pointer; }
.ai-scope-chip:hover { border-color: var(--primary); color: var(--text); }
.ai-scope-chip .app-icon { width: 13px; height: 13px; color: var(--primary); }
.ai-scope-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ai-scope-edit { color: var(--primary); }
.ai-scope-pop { position: absolute; z-index: 30; top: 38px; left: 0; width: 340px; padding: 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--panel); box-shadow: var(--shadow-lg); color: var(--text); }
.ai-scope-pop p { color: var(--muted); font-size: 12px; line-height: 1.6; }
.ai-scope-hint { font-size: 11px !important; }
.ai-scope-pop .btn-soft { display: inline-flex; text-decoration: none; margin-top: 4px; }
.ai-model-tag { font-size: 10px; color: var(--muted); white-space: nowrap; }
.ai-messages { flex: 1; overflow-y: auto; padding: 20px 22px 10px; display: flex; flex-direction: column; gap: 14px; min-height: 0; }
.ai-load-older { align-self: center; flex: none; width: max-content; }
.ai-error { align-self: center; color: var(--danger); font-size: 12px; }
.ai-composer { flex: none; padding: 8px 18px 14px; }
.ai-composer-hint { margin-top: 5px; text-align: center; color: var(--muted); font-size: 10px; }
@media (max-width: 900px) {
  .vue-ai { display: flex; flex-direction: column; height: 100%; }
  .ai-sidebar { display: flex; width: 100%; flex: 1; border-right: 0; }
  .ai-main { display: none; flex: 1; }
  .vue-ai.mobile-chat-open .ai-sidebar { display: none; }
  .vue-ai.mobile-chat-open .ai-main { display: flex; }
  .ai-main-head { padding: 12px 14px; }
  .ai-messages { padding: 14px 12px 8px; }
  .ai-composer { padding: 6px 8px 10px; }
  .ai-scope-chip { max-width: 42vw; }
  .ai-main-head .mobile-back { display: grid; place-items: center; flex: none; }
}
</style>
