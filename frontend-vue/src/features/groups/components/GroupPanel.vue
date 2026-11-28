<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useGroupStore } from '@/features/groups/stores/group'
import { searchFriends } from '@/features/groups/api'
import { useAuthStore } from '@/features/auth/stores/auth'
import { request } from '@/shared/api/http'

interface Friend {
  userId: string
  username: string
  nickname?: string
  remark?: string
}

const props = defineProps<{ conversationId: string }>()
const emit = defineEmits<{ close: []; changed: []; left: [] }>()
const group = useGroupStore()
const auth = useAuthStore()
const name = ref('')
const notice = ref('')
const addingOpen = ref(false)
const friends = ref<Friend[]>([])
const selected = ref<Set<string>>(new Set())
const joinRequests = ref<Array<{ id: string; nickname?: string; username: string; message?: string }>>([])
const maxMembers = ref(100)
const avatarInput = ref<HTMLInputElement | null>(null)
const uploadingAvatar = ref(false)

const isManager = computed(() => ['OWNER', 'ADMIN'].includes(group.detail?.myRole || ''))
const isOwner = computed(() => group.detail?.myRole === 'OWNER')
const meId = computed(() => String(auth.profile?.id || ''))
const availableFriends = computed(() => friends.value.filter((friend) =>
  !group.detail?.members.some((member) => member.userId === friend.userId)))

function displayName(member: { nickname?: string; username: string }) {
  return member.nickname || member.username
}

function friendName(friend: Friend) {
  return friend.remark || friend.nickname || friend.username
}

async function load() {
  await group.load(props.conversationId)
  name.value = group.detail?.name || ''
  notice.value = group.detail?.notice || ''
  maxMembers.value = group.detail?.maxMembers || 100
}

async function loadRequests() {
  if (!group.detail || !isManager.value) return
  try {
    joinRequests.value = await group.requests()
  } catch {
    joinRequests.value = []
  }
}

async function invite() {
  try {
    const result = await group.invite()
    if (result) {
      await navigator.clipboard?.writeText(result.url).catch(() => null)
      window.alert(`邀请链接（已尝试复制）：\n${result.url}`)
    }
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '生成邀请失败')
  }
}

async function mute(member: { userId: string; muteUntil?: string }) {
  if (member.muteUntil) {
    try {
      await group.unmute(member.userId)
    } catch (e) {
      window.alert(e instanceof Error ? e.message : '解除禁言失败')
    }
    return
  }
  const minutes = Number(window.prompt('禁言时长（分钟）', '10'))
  if (!Number.isFinite(minutes) || minutes <= 0) return
  try {
    await group.mute(member.userId, Math.round(minutes * 60))
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '禁言失败')
  }
}

async function transfer(member: { userId: string; nickname?: string; username: string }) {
  if (!window.confirm(`把群主转让给 ${displayName(member)}？`)) return
  try {
    await group.transfer(member.userId)
    emit('changed')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '转让失败')
  }
}

async function approve(requestId: string) {
  try {
    await group.approve(requestId)
    joinRequests.value = joinRequests.value.filter((item) => item.id !== requestId)
    emit('changed')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '操作失败')
  }
}

async function reject(requestId: string) {
  try {
    await group.reject(requestId)
    joinRequests.value = joinRequests.value.filter((item) => item.id !== requestId)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '操作失败')
  }
}

async function toggleJoinMode() {
  try {
    await group.update({ joinMode: group.detail?.joinMode === 'APPROVAL' ? 'FREE' : 'APPROVAL' })
    emit('changed')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '修改入群方式失败')
  }
}

async function toggleMuteAll() {
  try {
    await group.update({ muteAll: !group.detail?.muteAll })
    emit('changed')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '修改全员禁言失败')
  }
}

async function chooseAvatar(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  uploadingAvatar.value = true
  try {
    const form = new FormData()
    form.append('file', file)
    form.append('purpose', 'AVATAR')
    const uploaded = await request<{ url: string }>('/files/upload', { method: 'POST', body: form })
    await group.update({ avatarUrl: uploaded.url })
    emit('changed')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '群头像上传失败')
  } finally {
    uploadingAvatar.value = false
  }
}

function avatarSrc(url?: string) {
  return url ? new URL(url, window.location.origin).href : ''
}

async function save() {
  try {
    const body: { name: string; notice: string; maxMembers?: number } = {
      name: name.value.trim(), notice: notice.value.trim()
    }
    if (isOwner.value && maxMembers.value >= 2) body.maxMembers = maxMembers.value
    await group.update(body)
    emit('changed')
    window.alert('群资料已更新')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '保存失败')
  }
}

async function openAdd() {
  addingOpen.value = true
  selected.value = new Set()
  if (!friends.value.length) {
    try {
      friends.value = await searchFriends()
    } catch (e) {
      window.alert(e instanceof Error ? e.message : '加载好友失败')
    }
  }
}

function toggle(id: string) {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}

async function addSelected() {
  try {
    await group.addMembers(Array.from(selected.value))
    addingOpen.value = false
    selected.value = new Set()
    emit('changed')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '添加成员失败')
  }
}

async function remove(member: { userId: string; role: string }) {
  const self = member.userId === meId.value
  if (!window.confirm(self ? '确定退出群聊？' : '确定移除该成员？')) return
  try {
    await group.removeMember(member.userId)
    emit('changed')
    if (self) {
      emit('left')
      emit('close')
    }
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '操作失败')
  }
}

async function toggleAdmin(member: { userId: string; role: string }) {
  if (!isOwner.value) return
  const next = member.role === 'ADMIN' ? 'MEMBER' : 'ADMIN'
  try {
    await group.setRole(member.userId, next)
    emit('changed')
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '设置角色失败')
  }
}

onMounted(async () => { await load(); await loadRequests() })
</script>

<template>
  <div class="gp-overlay" @click.self="emit('close')">
    <aside class="gp-panel">
      <header>
        <div class="gp-title">
          <button v-if="group.detail?.avatarUrl" class="gp-avatar-img" title="更换群头像" @click="avatarInput?.click()">
            <img :src="avatarSrc(group.detail.avatarUrl)" alt="">
          </button>
          <span v-else class="gp-avatar">{{ (group.detail?.name || '群').slice(0, 1) }}</span>
          <div>
            <h3>{{ group.detail?.name || '群聊资料' }}</h3>
            <p>{{ group.detail?.memberCount || 0 }} 人 · {{ group.detail?.myRole || '' }}</p>
          </div>
          <input ref="avatarInput" class="hidden" type="file" accept="image/jpeg,image/png,image/webp"
                 @change="chooseAvatar">
        </div>
        <button class="gp-close" @click="emit('close')">×</button>
      </header>
      <div v-if="group.loading" class="vue-empty">加载中…</div>
      <div v-else-if="group.error" class="vue-empty error">{{ group.error }}</div>
      <div v-else-if="group.detail" class="gp-body">
        <label>群名称<input v-model="name" maxlength="64" :disabled="!isManager"></label>
        <label>群公告<textarea v-model="notice" maxlength="512" rows="3" :disabled="!isManager" /></label>
        <label v-if="isOwner">成员上限<input v-model.number="maxMembers" type="number" min="2" max="500"></label>
        <div class="gp-head-actions">
          <button v-if="isManager" class="btn-soft" @click="save">保存群资料</button>
          <button v-if="isManager" class="btn-soft" @click="invite">邀请链接</button>
          <button v-if="isManager" class="btn-soft" @click="toggleJoinMode">
            {{ group.detail.joinMode === 'APPROVAL' ? '关闭入群审批' : '开启入群审批' }}
          </button>
          <button v-if="isManager" class="btn-soft" :class="{ danger: group.detail.muteAll }" @click="toggleMuteAll">
            {{ group.detail.muteAll ? '关闭全员禁言' : '开启全员禁言' }}
          </button>
        </div>

        <div class="gp-members-head">
          <span>群成员（{{ group.detail.memberCount }}）</span>
          <button v-if="isManager" class="btn-soft sm" @click="openAdd">＋ 添加成员</button>
        </div>
        <div class="gp-members">
          <div v-for="member in group.detail.members" :key="member.userId" class="gp-member">
            <span class="gp-avatar">{{ displayName(member).slice(0, 1) }}</span>
            <span class="gp-member-main">
              <span class="gp-member-name">{{ displayName(member) }}</span>
              <span class="gp-role">{{ member.role === 'OWNER' ? '群主' : member.role === 'ADMIN' ? '管理员' : '成员' }}</span>
            </span>
            <span class="gp-member-actions">
              <button v-if="isOwner && member.role !== 'OWNER'" @click="toggleAdmin(member)">
                {{ member.role === 'ADMIN' ? '取消管理员' : '设为管理员' }}
              </button>
              <button v-if="isManager && member.role !== 'OWNER'" @click="mute(member)">
                {{ member.muteUntil ? '解除禁言' : '禁言' }}
              </button>
              <button v-if="isOwner && member.role !== 'OWNER'" @click="transfer(member)">转让群主</button>
              <button v-if="member.role !== 'OWNER' && (isManager || member.userId === meId)"
                      class="danger" @click="remove(member)">
                {{ member.userId === meId ? '退出' : '移除' }}
              </button>
            </span>
          </div>
        </div>

        <div v-if="isManager && joinRequests.length" class="gp-requests">
          <div class="gp-members-head">入群申请</div>
          <div v-for="request in joinRequests" :key="request.id" class="gp-member">
            <span class="gp-avatar">{{ (request.nickname || request.username).slice(0, 1) }}</span>
            <span class="gp-member-main">
              <span class="gp-member-name">{{ request.nickname || request.username }}</span>
              <span class="gp-role">{{ request.message || '申请加入群聊' }}</span>
            </span>
            <button class="btn-soft sm" @click="approve(request.id)">通过</button>
            <button class="btn-soft sm danger" @click="reject(request.id)">拒绝</button>
          </div>
        </div>

        <div class="gp-danger">
          <button v-if="isOwner" class="btn-soft danger" @click="group.dissolve().then(() => { emit('left'); emit('close') })">
            解散群聊
          </button>
          <button v-else-if="group.detail.myRole !== 'OWNER'" class="btn-soft danger"
                  @click="remove({ userId: group.detail.members.find((m) => m.userId === meId)?.userId || '', role: group.detail.myRole })">
            退出群聊
          </button>
        </div>
      </div>

      <div v-if="addingOpen" class="gp-add">
        <h4>添加成员</h4>
        <div class="gp-members">
          <button v-for="friend in availableFriends" :key="friend.userId" class="gp-member gp-add-row"
                  :class="{ selected: selected.has(friend.userId) }" @click="toggle(friend.userId)">
            <span class="gp-avatar">{{ friendName(friend).slice(0, 1) }}</span>
            <span class="gp-member-main">{{ friendName(friend) }}</span>
            <span>{{ selected.has(friend.userId) ? '✓' : '' }}</span>
          </button>
          <div v-if="!availableFriends.length" class="vue-empty">没有可添加的好友</div>
        </div>
        <div class="gp-add-actions">
          <button class="btn-soft" @click="addingOpen = false">取消</button>
          <button class="btn-primary" :disabled="!selected.size" @click="addSelected">添加</button>
        </div>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.gp-overlay { position: fixed; inset: 0; z-index: 110; background: rgba(8,12,20,.4); display: flex; justify-content: flex-end; }
.gp-panel { width: min(420px, 94vw); height: 100%; background: var(--panel); border-left: 1px solid var(--line); overflow-y: auto; padding: 18px; box-shadow: var(--shadow-lg); }
.gp-panel header { display: flex; justify-content: space-between; gap: 10px; }
.gp-title { display: flex; align-items: center; gap: 10px; }
.gp-avatar-img { width: 42px; height: 42px; border-radius: 13px; overflow: hidden; border: 0; padding: 0; cursor: pointer; flex: none; }
.gp-avatar-img img { width: 100%; height: 100%; object-fit: cover; }
.gp-panel h3 { margin: 0; }
.gp-panel header p { margin: 4px 0 0; color: var(--muted); font-size: 11px; }
.gp-close { border: 0; background: transparent; color: var(--muted); font-size: 22px; cursor: pointer; }
.gp-body { display: flex; flex-direction: column; gap: 10px; margin-top: 16px; }
.gp-body label { display: flex; flex-direction: column; gap: 5px; font-size: 11px; color: var(--muted); }
.gp-body input, .gp-body textarea { padding: 9px 10px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel-2); color: var(--text); resize: vertical; }
.gp-members-head { display: flex; justify-content: space-between; align-items: center; margin-top: 12px; font-size: 12px; color: var(--muted); }
.gp-members { display: flex; flex-direction: column; gap: 3px; margin-top: 6px; max-height: 380px; overflow-y: auto; }
.gp-member { display: flex; align-items: center; gap: 8px; padding: 7px 4px; border-radius: 8px; }
.gp-add-row { border: 0; background: transparent; color: var(--text); text-align: left; cursor: pointer; }
.gp-add-row:hover, .gp-add-row.selected { background: var(--panel-2); }
.gp-avatar { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; background: linear-gradient(135deg, #7aa2ff, #a78bfa); color: #fff; flex: none; }
.gp-member-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.gp-member-name { font-size: 12px; font-weight: 600; }
.gp-role { color: var(--muted); font-size: 10px; }
.gp-member-actions { display: none; gap: 4px; flex: none; }
.gp-member:hover .gp-member-actions { display: flex; }
.gp-member-actions button { border: 0; background: transparent; color: var(--muted); font-size: 10px; cursor: pointer; }
.gp-member-actions button:hover { color: var(--primary); }
.gp-member-actions .danger { color: var(--danger); }
.gp-head-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.gp-requests { margin-top: 16px; border-top: 1px solid var(--line); padding-top: 10px; }
.gp-danger { margin-top: 18px; border-top: 1px solid var(--line); padding-top: 14px; }
.gp-add { margin-top: 18px; border-top: 1px solid var(--line); padding-top: 14px; }
.gp-add-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
</style>
