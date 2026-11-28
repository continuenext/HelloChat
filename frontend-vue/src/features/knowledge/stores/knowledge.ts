import { ref } from 'vue'
import { defineStore } from 'pinia'
import * as kbApi from '@/features/knowledge/api'
import type { KbDocument, KbTree } from '@/features/knowledge/types'

export const useKnowledgeStore = defineStore('knowledge', () => {
  const trees = ref<KbTree[]>([])
  const activeKbId = ref('')
  const documents = ref<KbDocument[]>([])
  const loading = ref(false)
  const docsLoading = ref(false)
  const uploading = ref(false)
  const error = ref('')

  const activeTree = () => trees.value.find((tree) => tree.kbId === activeKbId.value) || null

  async function loadTrees(selectFirst = false) {
    loading.value = true
    error.value = ''
    try {
      const data = await kbApi.myTree()
      trees.value = data.map((tree) => ({
        ...tree,
        kbId: String(tree.kbId),
        folders: (tree.folders || []).map(normalizeFolder)
      }))
      if (selectFirst || !trees.value.some((tree) => tree.kbId === activeKbId.value)) {
        activeKbId.value = trees.value[0]?.kbId || ''
      }
      if (activeKbId.value) await loadDocuments()
    } catch (e) {
      error.value = e instanceof Error ? e.message : '加载知识库失败'
    } finally {
      loading.value = false
    }
  }

  function normalizeFolder(folder: KbTree['folders'][number]): KbTree['folders'][number] {
    return {
      ...folder,
      id: String(folder.id),
      kbId: String(folder.kbId),
      parentId: folder.parentId ? String(folder.parentId) : undefined,
      children: (folder.children || []).map(normalizeFolder)
    }
  }

  async function selectKb(id: string) {
    activeKbId.value = String(id)
    await loadDocuments()
  }

  async function loadDocuments() {
    if (!activeKbId.value) {
      documents.value = []
      return
    }
    docsLoading.value = true
    try {
      const data = await kbApi.documents(activeKbId.value)
      documents.value = data.map((doc) => ({
        ...doc,
        id: String(doc.id),
        kbId: String(doc.kbId),
        folderId: doc.folderId ? String(doc.folderId) : undefined
      }))
    } catch (e) {
      error.value = e instanceof Error ? e.message : '加载文档失败'
    } finally {
      docsLoading.value = false
    }
  }

  async function createFolder(name: string, parentId?: string) {
    if (!activeKbId.value) return
    await kbApi.createFolder(activeKbId.value, name, parentId)
    await loadTrees()
  }

  async function upload(file: File, folderId?: string) {
    if (!activeKbId.value) return
    uploading.value = true
    try {
      await kbApi.uploadDocument(activeKbId.value, file, folderId)
      await loadDocuments()
    } finally {
      uploading.value = false
    }
  }

  async function removeDocument(document: KbDocument) {
    await kbApi.deleteDocument(document.kbId, document.id)
    documents.value = documents.value.filter((item) => item.id !== document.id)
  }

  async function reindex(document: KbDocument) {
    await kbApi.reindexDocument(document.kbId, document.id)
    await loadDocuments()
  }

  async function createKb(name: string) {
    await kbApi.createKb(name)
    await loadTrees(true)
  }

  async function renameKb(name: string) {
    if (!activeKbId.value) return
    await kbApi.updateKb(activeKbId.value, name)
    await loadTrees()
  }

  async function deleteKb() {
    if (!activeKbId.value) return
    await kbApi.deleteKb(activeKbId.value)
    activeKbId.value = ''
    await loadTrees(true)
  }

  async function renameFolder(folderId: string, name: string) {
    if (!activeKbId.value) return
    await kbApi.renameFolder(activeKbId.value, folderId, name)
    await loadTrees()
  }

  async function deleteFolder(folderId: string) {
    if (!activeKbId.value) return
    await kbApi.deleteFolder(activeKbId.value, folderId)
    await loadTrees()
  }

  return {
    trees, activeKbId, documents, loading, docsLoading, uploading, error,
    activeTree, loadTrees, selectKb, loadDocuments, createFolder, upload,
    removeDocument, reindex, createKb, renameKb, deleteKb, renameFolder, deleteFolder
  }
})
