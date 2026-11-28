<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useChatStore } from '@/features/chat/stores/chat'
import { useAuthStore } from '@/features/auth/stores/auth'
import { useRealtimeStore } from '@/features/realtime/store'
import AppIcon from '@/shared/ui/AppIcon.vue'
import type { ChatMessage } from '@/features/chat/types'
import { claimRedPacket, createRedPacket, redPacketDetail, type RedPacketDetail, type RedPacketMessage } from '@/features/chat/redpacket'
import GroupCreateModal from '@/features/groups/components/GroupCreateModal.vue'
import GroupPanel from '@/features/groups/components/GroupPanel.vue'
import { groupByConversation } from '@/features/groups/api'
import type { GroupMember } from '@/features/groups/types'

const chat = useChatStore()
const auth = useAuthStore()
const realtime = useRealtimeStore()
const search = ref('')
const draft = ref('')
const messagesBox = ref<HTMLElement | null>(null)
const imageInput = ref<HTMLInputElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const previewImage = ref('')
const redPacketOpen = ref(false)
const redPacketBusy = ref(false)
const redPacketDetailData = ref<RedPacketDetail | null>(null)
const redPacketCreateOpen = ref(false)
const redPacketForm = ref({ amount: '8.88', count: 5, blessing: '恭喜发财，大吉大利', type: 'LUCKY' })
const groupCreateOpen = ref(false)
const groupPanelConversationId = ref('')
const quotedMessage = ref<ChatMessage | null>(null)
const forwardItems = ref<ChatMessage[]>([])
const selecting = ref(false)
const selectedIds = ref<Set<string>>(new Set())
const groupMembers = ref<GroupMember[]>([])
const mentionOpen = ref(false)
const mentionIds = ref<Set<string>>(new Set())
const forwardOpen = ref(false)
const mobileChatOpen = ref(false)

const filtered = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) return chat.conversations
  return chat.conversations.filter((item) => {
    const name = item.name || item.peer?.nickname || item.peer?.username || ''
    return name.toLowerCase().includes(keyword)
  })
})

function conversationName(item: typeof chat.conversations[number]) {
  return item.name || item.peer?.nickname || item.peer?.username || (String(item.type).toUpperCase() === 'GROUP' ? '群聊' : '会话')
}

function preview(item: typeof chat.conversations[number]) {
  if (!item.lastMessage) return '暂无消息'
  if (item.lastMessage.recalled) return '消息已撤回'
  if (item.lastMessage.type === 'IMAGE') return '[图片]'
  if (item.lastMessage.type === 'FILE') return '[文件]'
  if (item.lastMessage.type === 'REDPACKET') return '[红包]'
  return item.lastMessage.content || ''
}

function isSelf(message: ChatMessage) {
  return message.senderId === 'me' || String(message.senderId) === String(auth.profile?.id)
}

interface ChatAttachment {
  url?: string
  fileName?: string
  sizeBytes?: number
  contentType?: string
}

function attachment(message: ChatMessage): ChatAttachment | null {
  if (message.type !== 'IMAGE' && message.type !== 'FILE') return null
  try {
    return JSON.parse(message.content) as ChatAttachment
  } catch {
    return null
  }
}

function redPacket(message: ChatMessage): RedPacketMessage | null {
  if (message.type !== 'REDPACKET') return null
  try {
    return JSON.parse(message.content) as RedPacketMessage
  } catch {
    return null
  }
}

function yuan(cents?: number) {
  return `¥${((cents || 0) / 100).toFixed(2)}`
}

function absoluteUrl(url?: string) {
  if (!url) return ''
  return new URL(url, window.location.origin).href
}

function sizeLabel(bytes?: number) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

interface QuoteInfo {
  messageId?: string
  senderId?: string
  snippet?: string
  type?: string
}

function quote(message: ChatMessage): QuoteInfo | null {
  if (!message.extra) return null
  try {
    const extra = JSON.parse(message.extra) as { quote?: QuoteInfo }
    return extra.quote || null
  } catch {
    return null
  }
}

function quoteSender(message: ChatMessage) {
  const item = quote(message)
  if (!item) return ''
  return item.senderId === String(auth.profile?.id) ? '我' : chat.activeTitle
}

function canRecall(message: ChatMessage) {
  if (!isSelf(message) || message.recalled || String(message.id).startsWith('tmp_')) return false
  if (!message.createdAt) return true
  return Date.now() - new Date(message.createdAt).getTime() <= 120_000
}

function reply(message: ChatMessage) {
  if (message.recalled || String(message.id).startsWith('tmp_')) return
  quotedMessage.value = message
  nextTick(() => document.querySelector<HTMLTextAreaElement>('.vue-chat .composer-box textarea')?.focus())
}

async function recall(message: ChatMessage) {
  if (!window.confirm('撤回这条消息？')) return
  try {
    await chat.recall(message)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '撤回失败')
  }
}

async function remove(message: ChatMessage) {
  if (!window.confirm('删除这条消息？')) return
  try {
    await chat.removeMessage(message)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}

async function favorite(message: ChatMessage) {
  try {
    await chat.favorite(message)
    window.alert('已收藏')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '收藏失败')
  }
}

function openForward(message: ChatMessage) {
  forwardItems.value = [message]
  forwardOpen.value = true
}

function selectedMessages() {
  return chat.messages.filter((item) => selectedIds.value.has(String(item.id)))
}

function toggleSelect(message: ChatMessage) {
  const next = new Set(selectedIds.value)
  const id = String(message.id)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selectedIds.value = next
}

function toggleSelecting() {
  selecting.value = !selecting.value
  selectedIds.value = new Set()
}

function openBatchForward() {
  const items = selectedMessages()
  if (!items.length) return
  forwardItems.value = items
  forwardOpen.value = true
}

async function deleteSelected() {
  const items = selectedMessages()
  if (!items.length || !window.confirm(`删除选中的 ${items.length} 条消息？`)) return
  try {
    await chat.removeMessages(items)
    selecting.value = false
    selectedIds.value = new Set()
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}

async function forwardTo(conversationId: string) {
  if (!forwardItems.value.length) return
  try {
    await chat.forwardMany(forwardItems.value, conversationId)
    forwardOpen.value = false
    forwardItems.value = []
    selecting.value = false
    selectedIds.value = new Set()
    window.alert('已转发')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '转发失败')
  }
}

function messageText(message: ChatMessage) {
  if (message.recalled) return '消息已撤回'
  if (message.type === 'IMAGE') return '[图片]'
  if (message.type === 'FILE') return '[文件]'
  if (message.type === 'REDPACKET') return '[红包]'
  return message.content
}

function formatTime(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
}

function scrollToBottom() {
  nextTick(() => {
    const box = messagesBox.value
    if (box) box.scrollTop = box.scrollHeight
  })
}

function onConversation(item: typeof chat.conversations[number]) {
  mobileChatOpen.value = true
  if (String(item.conversationId) !== String(chat.activeId)) {
    chat.openConversation(String(item.conversationId)).then(scrollToBottom)
  }
}

async function chooseAttachment(event: Event, kind: 'IMAGE' | 'FILE') {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    await chat.sendAttachment(file, kind)
    scrollToBottom()
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '发送失败')
  }
}

async function openRedPacket(message: ChatMessage) {
  const packet = redPacket(message)
  if (!packet?.packetId) return
  redPacketOpen.value = true
  redPacketBusy.value = true
  redPacketDetailData.value = null
  try {
    redPacketDetailData.value = await redPacketDetail(packet.packetId)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '加载红包失败')
  } finally {
    redPacketBusy.value = false
  }
}

async function claimRedPacketNow() {
  const packet = redPacketDetailData.value
  if (!packet || redPacketBusy.value) return
  redPacketBusy.value = true
  try {
    const result = await claimRedPacket(packet.id)
    redPacketDetailData.value = await redPacketDetail(packet.id)
    window.alert(result.alreadyClaimed ? '你已经领过这个红包了' : `领取成功：${yuan(result.amountCents)}`)
    await chat.openConversation(chat.activeId)
    scrollToBottom()
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '领取失败')
  } finally {
    redPacketBusy.value = false
  }
}

function openRedPacketCreate() {
  const single = String(chat.activeConversation?.type || '').toUpperCase() !== 'GROUP'
  redPacketForm.value = {
    amount: '8.88',
    count: single ? 1 : 5,
    blessing: '恭喜发财，大吉大利',
    type: single ? 'NORMAL' : 'LUCKY'
  }
  redPacketCreateOpen.value = true
}

async function submitRedPacket() {
  if (!chat.activeId || redPacketBusy.value) return
  const amount = Math.round(Number(redPacketForm.value.amount) * 100)
  const count = Math.floor(Number(redPacketForm.value.count))
  if (!(amount >= 1) || !(count >= 1)) {
    window.alert('金额或个数不合法')
    return
  }
  redPacketBusy.value = true
  try {
    await createRedPacket(chat.activeId, {
      type: redPacketForm.value.type,
      totalAmountCents: amount,
      count,
      blessing: redPacketForm.value.blessing.trim() || '恭喜发财，大吉大利'
    })
    redPacketCreateOpen.value = false
    await chat.openConversation(chat.activeId)
    scrollToBottom()
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '发红包失败')
  } finally {
    redPacketBusy.value = false
  }
}

async function loadGroupMembers() {
  groupMembers.value = []
  const conversation = chat.activeConversation
  if (!conversation || String(conversation.type).toUpperCase() !== 'GROUP') return
  try {
    const detail = await groupByConversation(String(conversation.conversationId))
    groupMembers.value = detail.members
  } catch {
    groupMembers.value = []
  }
}

function insertMention(member: GroupMember) {
  const name = member.nickname || member.username
  const prefix = draft.value && !draft.value.endsWith(' ') ? ' ' : ''
  draft.value += `${prefix}@${name} `
  mentionIds.value = new Set(mentionIds.value).add(member.userId)
  mentionOpen.value = false
}

async function groupCreated(conversationId: string) {
  groupCreateOpen.value = false
  await chat.loadConversations()
  await chat.openConversation(conversationId)
  mobileChatOpen.value = true
  scrollToBottom()
}

async function reloadAfterGroupChange() {
  await chat.loadConversations()
  if (chat.activeId) await chat.openConversation(chat.activeId)
}

async function send() {
  if (!draft.value.trim()) return
  const content = draft.value
  draft.value = ''
  try {
    await chat.send(content, quotedMessage.value?.id, Array.from(mentionIds.value))
    quotedMessage.value = null
    mentionIds.value = new Set()
    scrollToBottom()
  } catch {
    draft.value = content
  }
}

watch(() => chat.messages.length, scrollToBottom)
watch(() => chat.activeId, loadGroupMembers)
onMounted(async () => {
  await chat.loadConversations()
  scrollToBottom()
})
</script>

<template>
  <section class="vue-chat" :class="{ 'mobile-chat-open': mobileChatOpen }">
    <aside class="list-panel">
      <header class="list-head">
        <div>
          <h2>消息</h2>
          <p>{{ chat.conversations.length }} 个会话 · {{ realtime.status === 'online' ? '实时在线' : (realtime.status === 'connecting' ? '连接中…' : '离线') }}</p>
        </div>
        <button class="icon-btn labeled" title="发起群聊" @click="groupCreateOpen = true">
          <span>＋</span><span>发起群聊</span>
        </button>
      </header>
      <div class="search-box">
        <AppIcon name="search" />
        <input v-model="search" placeholder="搜索会话">
      </div>
      <div class="list-content">
        <div v-if="chat.loading" class="vue-empty"><span class="kb-spinner" />加载会话…</div>
        <button v-for="item in filtered" :key="item.conversationId" class="conv-item"
                :class="{ active: String(item.conversationId) === String(chat.activeId) }"
                @click="onConversation(item)">
          <span class="conv-avatar">{{ conversationName(item).slice(0, 1) }}</span>
          <span class="conv-main">
            <span class="conv-name">{{ conversationName(item) }}</span>
            <span class="conv-preview">{{ preview(item) }}</span>
          </span>
          <span class="conv-side">
            <span class="conv-time">{{ formatTime(item.lastMessage?.createdAt) }}</span>
            <span v-if="item.unreadCount" class="conv-unread">{{ item.unreadCount }}</span>
          </span>
        </button>
        <div v-if="!chat.loading && !filtered.length" class="vue-empty">没有匹配的会话</div>
      </div>
    </aside>

    <main class="main-panel">
      <div v-if="!chat.activeConversation" class="vue-empty full">选择一个会话开始聊天</div>
      <div v-else class="chat-view">
        <header class="chat-head">
          <div class="chat-head-left">
            <button class="icon-btn mobile-back" aria-label="返回会话列表" @click="mobileChatOpen = false">‹</button>
            <div class="who">
              <div class="who-text">
                <div class="who-name">{{ chat.activeTitle }}</div>
                <div class="who-sub">{{ String(chat.activeConversation.type).toUpperCase() === 'GROUP' ? '群聊' : '单聊' }}</div>
              </div>
            </div>
          </div>
          <div class="chat-actions">
            <button class="icon-btn" :class="{ active: selecting }" title="多选"
                    @click="toggleSelecting">{{ selecting ? '取消' : '多选' }}</button>
            <button v-if="String(chat.activeConversation.type).toUpperCase() === 'GROUP'" class="icon-btn" title="群资料"
                    @click="groupPanelConversationId = String(chat.activeConversation.conversationId)">⋯</button>
          </div>
        </header>

        <div v-if="selecting" class="select-bar">
          <span>已选择 {{ selectedIds.size }} 条</span>
          <button class="btn-soft sm" :disabled="!selectedIds.size" @click="openBatchForward">转发</button>
          <button class="btn-soft sm danger" :disabled="!selectedIds.size" @click="deleteSelected">删除</button>
        </div>
        <div ref="messagesBox" class="messages">
          <button v-if="chat.messages.length >= 30" class="load-earlier" :disabled="chat.messagesLoading"
                  @click="chat.loadEarlier().then(scrollToBottom)">
            {{ chat.messagesLoading ? '加载中…' : '加载更早消息' }}
          </button>
          <div v-for="message in chat.messages" :key="message.id" class="msg-row"
               :class="{ self: isSelf(message), selected: selectedIds.has(String(message.id)), selecting }"
               @click="selecting && !message.recalled && toggleSelect(message)">
            <div class="bubble-wrap">
              <div v-if="quote(message)" class="quote-block">
                <span class="quote-name">{{ quoteSender(message) }}</span>
                <span class="quote-snippet">{{ quote(message)?.snippet }}</span>
              </div>
              <div v-if="message.recalled" class="bubble recalled">消息已撤回</div>
              <div v-else-if="message.type === 'IMAGE' && attachment(message)" class="bubble bare">
                <button type="button" class="chat-image" @click="previewImage = absoluteUrl(attachment(message)?.url)">
                  <img :src="absoluteUrl(attachment(message)?.url)" alt="图片" loading="lazy">
                </button>
              </div>
              <div v-else-if="message.type === 'REDPACKET' && redPacket(message)" class="bubble bare">
                <button type="button" class="redpacket-card" @click="openRedPacket(message)">
                  <span class="redpacket-icon">🧧</span>
                  <span>
                    <span class="redpacket-blessing">{{ redPacket(message)?.blessing || '恭喜发财，大吉大利' }}</span>
                    <span class="redpacket-hint">点击领取红包</span>
                  </span>
                </button>
              </div>
              <div v-else-if="message.type === 'FILE' && attachment(message)" class="bubble bare">
                <a class="chat-file" :href="absoluteUrl(attachment(message)?.url)"
                   :download="attachment(message)?.fileName || true">
                  <span class="file-ic">▤</span>
                  <span>
                    <span class="chat-file-name">{{ attachment(message)?.fileName || '文件' }}</span>
                    <span class="chat-file-size">{{ sizeLabel(attachment(message)?.sizeBytes) }}</span>
                  </span>
                </a>
              </div>
              <div v-else class="bubble">{{ messageText(message) }}</div>
              <span v-if="selecting && !message.recalled" class="select-check">{{ selectedIds.has(String(message.id)) ? '✓' : '' }}</span>
              <span class="meta">{{ formatTime(message.createdAt) }}</span>
              <span v-if="!message.recalled && !selecting" class="msg-actions">
                <button @click="reply(message)">回复</button>
                <button @click="favorite(message)">收藏</button>
                <button @click="openForward(message)">转发</button>
                <button v-if="canRecall(message)" @click="recall(message)">撤回</button>
                <button class="danger" @click="remove(message)">删除</button>
              </span>
            </div>
          </div>
          <div v-if="!chat.messages.length && !chat.messagesLoading" class="vue-empty">还没有消息，打个招呼吧</div>
        </div>

        <div class="composer">
          <div class="composer-tools">
            <button class="tool-btn" title="发送图片" :disabled="chat.uploading" @click="imageInput?.click()">🖼️</button>
            <button class="tool-btn" title="发送文件" :disabled="chat.uploading" @click="fileInput?.click()">📎</button>
            <button v-if="String(chat.activeConversation.type).toUpperCase() === 'GROUP'" class="tool-btn"
                    title="@ 成员" @click="mentionOpen = !mentionOpen">@</button>
            <button class="tool-btn" title="发红包" :disabled="chat.uploading" @click="openRedPacketCreate">🧧</button>
            <input ref="imageInput" class="hidden" type="file" accept="image/jpeg,image/png,image/webp,image/gif"
                   @change="chooseAttachment($event, 'IMAGE')">
            <input ref="fileInput" class="hidden" type="file" @change="chooseAttachment($event, 'FILE')">
            <span v-if="chat.uploading" class="composer-hint">上传中…</span>
          </div>
          <div v-if="quotedMessage" class="composer-quote">
            <div class="composer-quote-body">
              <span>{{ isSelf(quotedMessage) ? '我' : chat.activeTitle }}</span>
              <div>{{ messageText(quotedMessage) }}</div>
            </div>
            <button class="composer-quote-cancel" @click="quotedMessage = null">×</button>
          </div>
          <div v-if="mentionOpen" class="mention-pop">
            <div v-for="member in groupMembers" :key="member.userId" class="mention-row"
                 @click="insertMention(member)">
              {{ member.nickname || member.username }}
            </div>
            <div v-if="!groupMembers.length" class="vue-empty">暂无成员</div>
          </div>
          <div class="composer-box">
            <textarea v-model="draft" rows="1" maxlength="4000" placeholder="输入消息，Enter 发送"
                      @keydown.enter.exact.prevent="send" />
            <button class="send-btn" :disabled="chat.sending || !draft.trim()" title="发送" @click="send">
              <AppIcon name="send" />
            </button>
          </div>
        </div>
      </div>
    </main>
    <div v-if="forwardOpen" class="forward-overlay" @click.self="forwardOpen = false">
      <div class="forward-modal">
        <header><h3>转发到</h3><button @click="forwardOpen = false">×</button></header>
        <button v-for="item in chat.conversations.filter((c) => String(c.conversationId) !== String(chat.activeId))"
                :key="item.conversationId" class="forward-row" @click="forwardTo(String(item.conversationId))">
          <span class="conv-avatar">{{ conversationName(item).slice(0, 1) }}</span>
          <span>{{ conversationName(item) }}</span>
        </button>
        <div v-if="chat.conversations.length <= 1" class="vue-empty">没有其他会话可转发</div>
      </div>
    </div>
    <GroupCreateModal v-if="groupCreateOpen" @close="groupCreateOpen = false" @created="groupCreated" />
    <GroupPanel v-if="groupPanelConversationId" :conversation-id="groupPanelConversationId"
                @close="groupPanelConversationId = ''"
                @changed="reloadAfterGroupChange"
                @left="groupPanelConversationId = ''; chat.loadConversations()" />
    <div v-if="redPacketCreateOpen" class="rp-overlay" @click.self="redPacketCreateOpen = false">
      <div class="rp-modal">
        <h3>发红包</h3>
        <label>总金额（元）<input v-model="redPacketForm.amount" type="number" min="0.01" step="0.01"></label>
        <label>个数<input v-model.number="redPacketForm.count" type="number" min="1" max="100"
                       :disabled="String(chat.activeConversation?.type || '').toUpperCase() !== 'GROUP'"></label>
        <label v-if="String(chat.activeConversation?.type || '').toUpperCase() === 'GROUP'">类型
          <select v-model="redPacketForm.type">
            <option value="LUCKY">拼手气红包</option>
            <option value="NORMAL">普通红包</option>
          </select>
        </label>
        <label>祝福语<input v-model="redPacketForm.blessing" maxlength="64"></label>
        <div class="rp-actions">
          <button class="btn-soft" @click="redPacketCreateOpen = false">取消</button>
          <button class="btn-primary" :disabled="redPacketBusy" @click="submitRedPacket">
            {{ redPacketBusy ? '发送中…' : '塞钱进红包' }}
          </button>
        </div>
      </div>
    </div>
    <div v-if="redPacketOpen" class="rp-overlay" @click.self="redPacketOpen = false">
      <div class="rp-modal rp-detail">
        <button class="rp-close" @click="redPacketOpen = false">×</button>
        <div class="rp-icon">🧧</div>
        <h3>{{ redPacketDetailData?.blessing || '恭喜发财，大吉大利' }}</h3>
        <template v-if="redPacketDetailData">
          <p class="rp-summary">
            {{ yuan(redPacketDetailData.totalAmountCents) }} · {{ redPacketDetailData.totalCount }} 个 ·
            {{ redPacketDetailData.status === 'ACTIVE' ? '进行中' : (redPacketDetailData.status === 'EMPTY' ? '已领完' : '已结束') }}
          </p>
          <p v-if="redPacketDetailData.claimedByMe" class="rp-claimed">
            你已领取 {{ yuan(redPacketDetailData.myAmountCents) }}
          </p>
          <button v-else-if="redPacketDetailData.status === 'ACTIVE' && !redPacketBusy"
                  class="btn-primary rp-claim" @click="claimRedPacketNow">开红包</button>
          <p v-else-if="redPacketBusy" class="rp-summary">加载中…</p>
          <p v-else class="rp-summary">红包已领完或已过期</p>
          <div v-if="redPacketDetailData.records.length" class="rp-records">
            <div v-for="record in redPacketDetailData.records" :key="record.userId + record.claimedAt">
              <span>{{ record.nickname || record.userId }}</span>
              <strong>{{ yuan(record.amountCents) }}</strong>
            </div>
          </div>
        </template>
        <p v-else class="rp-summary">加载中…</p>
      </div>
    </div>
    <div v-if="previewImage" class="image-preview" @click="previewImage = ''">
      <img :src="previewImage" alt="预览">
      <button type="button" @click.stop="previewImage = ''">×</button>
    </div>
  </section>
</template>

<style scoped>
.vue-chat {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  min-width: 0;
  height: 100vh;
}
.vue-chat .list-panel { border-right: 1px solid var(--line); }
.vue-chat .main-panel { min-width: 0; }
.conv-item {
  width: 100%; display: flex; align-items: center; gap: 10px;
  padding: 10px 12px; border: 0; background: transparent; text-align: left;
  color: var(--text); cursor: pointer; border-radius: 10px;
}
.conv-item:hover { background: var(--panel-2); }
.conv-item.active { background: rgba(79, 124, 255, .1); }
.conv-avatar {
  width: 38px; height: 38px; border-radius: 12px; flex: none;
  display: grid; place-items: center; color: #fff; font-weight: 700;
  background: linear-gradient(135deg, #7aa2ff, #a78bfa);
}
.conv-main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 3px; }
.conv-name { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.conv-preview { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.conv-side { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex: none; }
.conv-time { font-size: 10px; color: var(--muted); }
.conv-unread { min-width: 16px; height: 16px; padding: 0 4px; border-radius: 8px; background: var(--danger); color: #fff; font-size: 9px; display: grid; place-items: center; }
.vue-empty { padding: 22px 12px; text-align: center; color: var(--muted); font-size: 12px; display: flex; align-items: center; justify-content: center; gap: 6px; }
.vue-empty.full { height: 100%; font-size: 13px; }
.load-earlier { align-self: center; border: 1px solid var(--line); background: var(--panel); color: var(--muted); border-radius: 8px; padding: 4px 10px; font-size: 11px; cursor: pointer; }
.chat-view { height: 100%; display: flex; flex-direction: column; min-width: 0; }
.chat-view .messages { flex: 1; overflow-y: auto; }
.chat-view .composer { flex: none; }
.select-bar { display: flex; align-items: center; gap: 8px; padding: 7px 14px; background: var(--panel); border-bottom: 1px solid var(--line); font-size: 12px; color: var(--muted); }
.select-bar span { flex: 1; }
.select-check { display: grid; place-items: center; width: 18px; height: 18px; border: 1px solid var(--line); border-radius: 50%; font-size: 11px; color: var(--primary); }
.msg-row.selected { background: rgba(79, 124, 255, .08); border-radius: 10px; }
.msg-actions { display: none; gap: 2px; margin-top: 1px; }
.msg-row:hover .msg-actions { display: flex; }
.msg-actions button { border: 0; background: transparent; color: var(--muted); font-size: 10px; cursor: pointer; padding: 1px 3px; border-radius: 4px; }
.msg-actions button:hover { background: var(--panel-2); color: var(--primary); }
.msg-actions button.danger { color: var(--danger); }
.quote-block { max-width: 100%; margin-bottom: 4px; }
.forward-overlay { position: fixed; inset: 0; z-index: 115; background: rgba(8,12,20,.45); display: grid; place-items: center; padding: 20px; }
.forward-modal { width: min(360px, 92vw); max-height: 70vh; overflow-y: auto; background: var(--panel); border: 1px solid var(--line); border-radius: 16px; padding: 16px; box-shadow: var(--shadow-lg); }
.forward-modal header { display: flex; justify-content: space-between; align-items: center; }
.forward-modal h3 { margin: 0 0 10px; }
.forward-modal header button { border: 0; background: transparent; color: var(--muted); font-size: 22px; cursor: pointer; }
.forward-row { width: 100%; display: flex; align-items: center; gap: 9px; border: 0; background: transparent; color: var(--text); padding: 9px 4px; border-radius: 8px; cursor: pointer; text-align: left; }
.forward-row:hover { background: var(--panel-2); }
@media (max-width: 900px) { .msg-actions { display: flex; flex-wrap: wrap; } }
.chat-image { padding: 0; border: 0; background: transparent; cursor: zoom-in; display: block; }
.chat-image img { max-width: min(320px, 60vw); max-height: 260px; border-radius: 12px; display: block; }
.chat-file {
  display: flex; align-items: center; gap: 10px; min-width: 200px;
  padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px;
  background: var(--panel); color: var(--text); text-decoration: none;
}
.chat-file .file-ic { width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center; background: var(--panel-2); color: var(--primary); }
.chat-file span:last-child { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.chat-file-name { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chat-file-size { font-size: 10px; color: var(--muted); }
.mention-pop { max-height: 220px; overflow-y: auto; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); margin-bottom: 6px; padding: 4px; }
.mention-row { padding: 8px 10px; border-radius: 7px; font-size: 12px; cursor: pointer; }
.mention-row:hover { background: var(--panel-2); color: var(--primary); }
.redpacket-card {
  display: flex; align-items: center; gap: 10px; width: 230px;
  border: 0; border-radius: 12px; padding: 12px 14px; cursor: pointer; text-align: left;
  color: #fff; background: linear-gradient(135deg, #ef5a4f, #d92f3d);
  box-shadow: 0 8px 20px rgba(217, 47, 61, .24);
}
.redpacket-icon { font-size: 28px; }
.redpacket-card span:last-child { display: flex; flex-direction: column; gap: 3px; }
.redpacket-blessing { font-size: 13px; font-weight: 600; }
.redpacket-hint { font-size: 10px; opacity: .8; }
.rp-overlay { position: fixed; inset: 0; z-index: 120; background: rgba(8,12,20,.55); display: grid; place-items: center; padding: 20px; }
.rp-modal { width: min(360px, 92vw); background: var(--panel); border: 1px solid var(--line); border-radius: 18px; padding: 22px; box-shadow: var(--shadow-lg); position: relative; }
.rp-modal h3 { margin: 0 0 14px; text-align: center; }
.rp-modal label { display: flex; flex-direction: column; gap: 5px; font-size: 11px; color: var(--muted); margin-bottom: 10px; }
.rp-modal input, .rp-modal select { padding: 9px 10px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel-2); color: var(--text); font-size: 13px; }
.rp-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.rp-close { position: absolute; top: 8px; right: 10px; border: 0; background: transparent; color: var(--muted); font-size: 22px; cursor: pointer; }
.rp-detail { text-align: center; }
.rp-icon { font-size: 42px; }
.rp-summary { color: var(--muted); font-size: 12px; }
.rp-claimed { color: var(--primary); font-size: 13px; font-weight: 600; }
.rp-claim { width: 100%; margin-top: 8px; }
.rp-records { margin-top: 14px; border-top: 1px solid var(--line); padding-top: 8px; display: flex; flex-direction: column; gap: 6px; }
.rp-records div { display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); }
.rp-records strong { color: var(--text); }
.image-preview { position: fixed; inset: 0; z-index: 120; background: rgba(8,12,20,.84); display: grid; place-items: center; padding: 24px; }
.image-preview img { max-width: 92vw; max-height: 86vh; border-radius: 12px; }
.image-preview button { position: fixed; top: 18px; right: 22px; width: 38px; height: 38px; border: 0; border-radius: 50%; background: rgba(255,255,255,.16); color: #fff; font-size: 22px; cursor: pointer; }
</style>
