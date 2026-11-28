<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useKnowledgeStore } from '@/features/knowledge/stores/knowledge'
import KbFolderNode from '@/features/knowledge/components/KbFolderNode.vue'
import AppIcon from '@/shared/ui/AppIcon.vue'
import KbMoveModal from '@/features/knowledge/components/KbMoveModal.vue'
import KbVersionsModal from '@/features/knowledge/components/KbVersionsModal.vue'
import KbAclPanel from '@/features/knowledge/components/KbAclPanel.vue'
import type { KbDocument, KbFolder } from '@/features/knowledge/types'

const kb = useKnowledgeStore()
const selectedFolderId = ref('')
const mobileDocsOpen = ref(false)
const search = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const moveDoc = ref<KbDocument | null>(null)
const versionsDoc = ref<KbDocument | null>(null)
const aclOpen = ref(false)
let pollTimer: number | null = null

const statusLabel: Record<string, string> = {
  PENDING: '等待处理', PROCESSING: '处理中', READY: '可用', FAILED: '处理失败'
}

const activeKb = computed(() => kb.trees.find((tree) => tree.kbId === kb.activeKbId) || null)
const selectedFolder = computed(() => {
  if (!selectedFolderId.value || !activeKb.value) return null
  return findFolder(activeKb.value.folders, selectedFolderId.value)
})

const visibleDocs = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  const folderIds = selectedFolder.value ? descendantIds(selectedFolder.value) : null
  return kb.documents.filter((doc) => {
    if (folderIds && (!doc.folderId || !folderIds.has(doc.folderId))) return false
    return !keyword || (doc.title || '').toLowerCase().includes(keyword)
  })
})

const hasPending = computed(() =>
  kb.documents.some((doc) => doc.status === 'PENDING' || doc.status === 'PROCESSING'))

function findFolder(folders: KbFolder[], id: string): KbFolder | null {
  for (const folder of folders) {
    if (folder.id === id) return folder
    const child = findFolder(folder.children || [], id)
    if (child) return child
  }
  return null
}

function descendantIds(folder: KbFolder): Set<string> {
  const ids = new Set<string>([folder.id])
  const walk = (item: KbFolder) => {
    for (const child of item.children || []) {
      ids.add(child.id)
      walk(child)
    }
  }
  walk(folder)
  return ids
}

function selectKb(id: string) {
  mobileDocsOpen.value = true
  selectedFolderId.value = ''
  search.value = ''
  kb.selectKb(id)
}

function selectFolder(folder: KbFolder) {
  mobileDocsOpen.value = true
  selectedFolderId.value = folder.id
}

async function createFolder() {
  if (!activeKb.value) return
  const name = window.prompt('新建文件夹', '新建文件夹')
  if (!name || !name.trim()) return
  try {
    await kb.createFolder(name.trim(), selectedFolder.value?.id)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '创建文件夹失败')
  }
}

async function renameKb() {
  if (!activeKb.value) return
  const name = window.prompt('重命名知识库', activeKb.value.kbName)
  if (!name || !name.trim()) return
  try {
    await kb.renameKb(name.trim())
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '重命名失败')
  }
}

async function deleteKb() {
  if (!activeKb.value || !window.confirm(`删除知识库「${activeKb.value.kbName}」？其中的文档也会删除。`)) return
  try {
    await kb.deleteKb()
    selectedFolderId.value = ''
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}

async function renameFolder(folder: KbFolder) {
  const name = window.prompt('重命名文件夹', folder.name)
  if (!name || !name.trim()) return
  try {
    await kb.renameFolder(folder.id, name.trim())
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '重命名失败')
  }
}

async function deleteFolder(folder: KbFolder) {
  if (!window.confirm(`删除文件夹「${folder.name}」？`)) return
  try {
    await kb.deleteFolder(folder.id)
    if (selectedFolderId.value === folder.id) selectedFolderId.value = ''
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}

async function createKb() {
  const name = window.prompt('新建知识库', '我的知识库')
  if (!name || !name.trim()) return
  try {
    await kb.createKb(name.trim())
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '创建知识库失败')
  }
}

async function chooseFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  for (const file of files) {
    try {
      await kb.upload(file, selectedFolder.value?.id)
    } catch (e) {
      window.alert(e instanceof Error ? e.message : '上传失败')
      break
    }
  }
}

async function removeDoc(doc: KbDocument) {
  if (!window.confirm(`删除文档「${doc.title}」？`)) return
  try {
    await kb.removeDocument(doc)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '删除失败')
  }
}

async function reindex(doc: KbDocument) {
  try {
    await kb.reindex(doc)
  } catch (e) {
    window.alert(e instanceof Error ? e.message : '重建索引失败')
  }
}

function formatSize(bytes?: number) {
  if (!bytes) return '-'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function startPolling() {
  if (pollTimer) window.clearInterval(pollTimer)
  pollTimer = window.setInterval(() => {
    if (hasPending.value) kb.loadDocuments().catch(() => null)
  }, 3000)
}

watch(hasPending, (pending) => {
  if (pending) startPolling()
  else if (pollTimer) {
    window.clearInterval(pollTimer)
    pollTimer = null
  }
}, { immediate: true })

onMounted(() => kb.loadTrees(true))
onBeforeUnmount(() => {
  if (pollTimer) window.clearInterval(pollTimer)
})
</script>

<template>
  <section class="vue-kb" :class="{ 'mobile-docs-open': mobileDocsOpen }">
    <aside class="kb-sidebar">
      <header class="kb-side-head">
        <div><h1>知识库</h1><p>文件夹 · 文档 · 向量索引</p></div>
        <div class="kb-head-actions">
          <button v-if="activeKb" class="btn-soft sm" title="重命名知识库" @click="renameKb">✎</button>
          <button v-if="activeKb" class="btn-soft sm danger" title="删除知识库" @click="deleteKb">×</button>
          <button class="btn-soft" title="新建知识库" @click="createKb">＋</button>
        </div>
      </header>
      <div class="kb-list">
        <button v-for="tree in kb.trees" :key="tree.kbId" class="kb-list-row"
                :class="{ active: tree.kbId === kb.activeKbId }" @click="selectKb(tree.kbId)">
          <span class="kb-list-icon">▣</span>
          <span class="kb-list-name">{{ tree.kbName }}</span>
          <span class="kb-list-scope">{{ tree.scope === 'PERSONAL' ? '个人' : tree.scope }}</span>
        </button>
        <div v-if="!kb.trees.length && !kb.loading" class="vue-empty">还没有知识库</div>
      </div>
      <div v-if="activeKb" class="kb-tree">
        <div class="kb-tree-head">
          <span>目录</span>
          <button class="btn-soft sm" @click="createFolder">＋ 文件夹</button>
        </div>
        <button class="kb-folder-row" :class="{ active: !selectedFolderId }" style="padding-left:10px"
                @click="selectedFolderId = ''">
          <span class="kb-folder-name">全部文档</span>
          <span class="kb-folder-count">{{ kb.documents.length }}</span>
        </button>
        <KbFolderNode v-for="folder in activeKb.folders" :key="folder.id" :node="folder"
                      :selected-id="selectedFolderId" @select="selectFolder"
                      @rename="renameFolder" @delete="deleteFolder" />
      </div>
    </aside>

    <main class="kb-main">
      <header class="kb-main-head">
        <button class="icon-btn mobile-back" aria-label="返回知识库列表" @click="mobileDocsOpen = false">‹</button>
        <div>
          <h2>{{ selectedFolder?.name || activeKb?.kbName || '知识库' }}</h2>
          <p>{{ visibleDocs.length }} 个文档{{ selectedFolder?.path ? ' · ' + selectedFolder.path : '' }}</p>
        </div>
        <div class="kb-actions">
          <div class="search-box">
            <AppIcon name="search" />
            <input v-model="search" placeholder="搜索文档">
          </div>
          <button v-if="activeKb" class="btn-soft sm" @click="aclOpen = true">权限</button>
          <button class="btn-primary sm" :disabled="!activeKb || kb.uploading" @click="fileInput?.click()">
            {{ kb.uploading ? '上传中…' : '上传文档' }}
          </button>
          <input ref="fileInput" class="hidden" type="file" multiple
                 accept=".pdf,.docx,.txt,.md" @change="chooseFiles">
        </div>
      </header>

      <div class="kb-doc-list">
        <div v-if="kb.error" class="vue-empty error">{{ kb.error }}</div>
        <div v-else-if="kb.docsLoading && !kb.documents.length" class="vue-empty">加载文档…</div>
        <div v-else-if="!visibleDocs.length" class="vue-empty">这个目录还没有文档</div>
        <div v-for="doc in visibleDocs" :key="doc.id" class="kb-doc-row">
          <span class="kb-doc-icon">▤</span>
          <span class="kb-doc-main">
            <span class="kb-doc-title">{{ doc.title }}</span>
            <span class="kb-doc-meta">
              {{ doc.sourceType || doc.fileName }} · {{ formatSize(doc.sizeBytes) }} · v{{ doc.version }}
              <template v-if="doc.folderPath"> · {{ doc.folderPath }}</template>
            </span>
            <span v-if="doc.errorMessage" class="kb-doc-error">{{ doc.errorMessage }}</span>
          </span>
          <span class="kb-doc-status" :class="doc.status.toLowerCase()">
            {{ statusLabel[doc.status] || doc.status }} · {{ doc.chunkCount }} 切片
          </span>
          <span class="kb-doc-actions">
            <button class="btn-soft sm" @click="moveDoc = doc">移动</button>
            <button class="btn-soft sm" @click="versionsDoc = doc">版本</button>
            <button class="btn-soft sm" :disabled="doc.status === 'PROCESSING'" @click="reindex(doc)">重建索引</button>
            <button class="btn-soft sm danger" @click="removeDoc(doc)">删除</button>
          </span>
        </div>
      </div>
    </main>
    <KbMoveModal v-if="moveDoc && activeKb" :document="moveDoc" :folders="activeKb.folders"
                 @close="moveDoc = null" @moved="kb.loadDocuments(); kb.loadTrees()" />
    <KbVersionsModal v-if="versionsDoc" :document="versionsDoc"
                     @close="versionsDoc = null" @changed="kb.loadDocuments()" />
    <KbAclPanel v-if="aclOpen && activeKb" :kb-id="activeKb.kbId" @close="aclOpen = false" />
  </section>
</template>

<style scoped>
.vue-kb { display: grid; grid-template-columns: 300px minmax(0, 1fr); height: 100vh; min-width: 0; }
.kb-sidebar { display: flex; flex-direction: column; background: var(--panel); border-right: 1px solid var(--line); min-width: 0; }
.kb-side-head { display: flex; align-items: center; justify-content: space-between; padding: 18px 16px 10px; }
.kb-side-head h1 { margin: 0; font-size: 17px; }
.kb-head-actions { display: flex; align-items: center; gap: 3px; }
.kb-side-head p { margin: 4px 0 0; font-size: 11px; color: var(--muted); }
.kb-list { padding: 0 8px 8px; border-bottom: 1px solid var(--line); }
.kb-list-row { width: 100%; display: flex; align-items: center; gap: 8px; border: 0; background: transparent; color: var(--text); padding: 9px 8px; border-radius: 9px; cursor: pointer; text-align: left; }
.kb-list-row:hover { background: var(--panel-2); }
.kb-list-row.active { background: rgba(79, 124, 255, .1); }
.kb-list-icon { color: var(--primary); }
.kb-list-name { flex: 1; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb-list-scope { font-size: 10px; color: var(--muted); }
.kb-tree { flex: 1; overflow-y: auto; padding: 8px; }
.kb-tree-head { display: flex; align-items: center; justify-content: space-between; padding: 4px 8px 8px; color: var(--muted); font-size: 11px; }
.kb-folder-row { width: 100%; display: flex; align-items: center; gap: 6px; border: 0; background: transparent; color: var(--text); padding: 7px 10px; border-radius: 8px; cursor: pointer; text-align: left; }
.kb-folder-row:hover { background: var(--panel-2); }
.kb-folder-row.active { background: rgba(79, 124, 255, .1); color: var(--primary); }
.kb-folder-name { flex: 1; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb-folder-count { font-size: 10px; color: var(--muted); }
.kb-main { display: flex; flex-direction: column; min-width: 0; background: var(--bg); }
.kb-main-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 16px 22px; background: var(--panel); border-bottom: 1px solid var(--line); }
.kb-main-head h2 { margin: 0; font-size: 16px; }
.kb-main-head p { margin: 4px 0 0; font-size: 11px; color: var(--muted); }
.kb-actions { display: flex; align-items: center; gap: 8px; }
.kb-actions .search-box { width: 200px; }
.kb-doc-list { flex: 1; overflow-y: auto; padding: 14px 22px; }
.kb-doc-row { display: flex; align-items: center; gap: 10px; padding: 12px 10px; border-bottom: 1px solid var(--line); }
.kb-doc-icon { color: var(--primary); }
.kb-doc-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.kb-doc-title { font-size: 13px; font-weight: 600; }
.kb-doc-meta { font-size: 11px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kb-doc-error { font-size: 11px; color: var(--danger); }
.kb-doc-status { font-size: 11px; color: var(--muted); white-space: nowrap; }
.kb-doc-status.ready { color: var(--green); }
.kb-doc-status.failed { color: var(--danger); }
.kb-doc-status.processing { color: var(--warning); }
.kb-doc-actions { display: flex; gap: 4px; flex: none; }
@media (max-width: 900px) {
  .vue-kb { display: flex; flex-direction: column; height: 100%; }
  .kb-sidebar { display: flex; width: 100%; flex: 1; border-right: 0; }
  .kb-main { display: none; flex: 1; }
  .vue-kb.mobile-docs-open .kb-sidebar { display: none; }
  .vue-kb.mobile-docs-open .kb-main { display: flex; }
  .kb-main-head { padding: 12px 14px; flex-wrap: wrap; }
  .kb-main-head .mobile-back { display: grid; place-items: center; flex: none; }
  .kb-actions { width: 100%; }
  .kb-actions .search-box { flex: 1; width: auto; }
  .kb-doc-list { padding: 10px 14px; }
  .kb-doc-actions { display: none; }
}
</style>
