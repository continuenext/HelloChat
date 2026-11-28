import { ref } from 'vue'
import { defineStore } from 'pinia'
import * as momentApi from '@/features/moments/api'
import type { Moment, MomentComment, MomentReport } from '@/features/moments/types'

export const useMomentsStore = defineStore('moments', () => {
  const moments = ref<Moment[]>([])
  const nextBeforeId = ref<string | null>(null)
  const loading = ref(false)
  const loadingMore = ref(false)
  const publishing = ref(false)
  const uploading = ref(false)
  const error = ref('')
  const images = ref<string[]>([])
  const searchResults = ref<Moment[]>([])
  const searchActive = ref(false)
  const reports = ref<MomentReport[]>([])

  function normalize(moment: Moment): Moment {
    return {
      ...moment,
      id: String(moment.id),
      images: moment.images || [],
      comments: (moment.comments || []).map((comment) => ({
        ...comment,
        id: String(comment.id),
        author: { ...comment.author, id: String(comment.author.id) }
      }))
    }
  }

  async function loadFeed(reset = true) {
    if (reset) {
      loading.value = true
      error.value = ''
      moments.value = []
      nextBeforeId.value = null
    } else {
      loadingMore.value = true
    }
    try {
      const result = await momentApi.feed(reset ? undefined : nextBeforeId.value || undefined)
      const items = (result.moments || []).map(normalize)
      moments.value = reset ? items : moments.value.concat(items)
      nextBeforeId.value = result.nextBeforeId ? String(result.nextBeforeId) : null
    } catch (e) {
      error.value = e instanceof Error ? e.message : '加载朋友圈失败'
    } finally {
      loading.value = false
      loadingMore.value = false
    }
  }

  async function uploadImage(file: File) {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      throw new Error('仅支持 JPG / PNG / WEBP / GIF')
    }
    if (file.size > 5 * 1024 * 1024) throw new Error('单张图片不能超过 5MB')
    if (images.value.length >= 9) throw new Error('最多只能上传 9 张图片')
    uploading.value = true
    try {
      const uploaded = await momentApi.uploadImage(file)
      images.value = images.value.concat(new URL(uploaded.url, window.location.origin).href)
      return uploaded
    } finally {
      uploading.value = false
    }
  }

  function removeImage(index: number) {
    images.value = images.value.filter((_, i) => i !== index)
  }

  async function search(keyword: string) {
    const value = keyword.trim()
    if (!value) {
      searchActive.value = false
      searchResults.value = []
      return
    }
    const result = await momentApi.search(value)
    searchResults.value = (result.moments || []).map(normalize)
    searchActive.value = true
  }

  async function report(moment: Moment, reason: string) {
    await momentApi.report(moment.id, reason)
  }

  async function loadReports() {
    reports.value = (await momentApi.reports()).map((item) => ({
      ...item,
      id: String(item.id),
      momentId: String(item.momentId),
      reporter: item.reporter ? { ...item.reporter, id: String(item.reporter.id) } : undefined,
      author: item.author ? { ...item.author, id: String(item.author.id) } : undefined
    }))
  }

  async function handleReport(item: MomentReport, action: 'DISMISS' | 'DELETE') {
    await momentApi.handleReport(item.id, action)
    reports.value = reports.value.filter((report) => report.id !== item.id)
    if (action === 'DELETE') await loadFeed()
  }

  async function publish(content: string, visibility: string, visibleUserIds: string[] = []) {
    if (publishing.value) return
    if (!content.trim() && !images.value.length) throw new Error('写点什么或添加图片再发布吧')
    if (uploading.value) throw new Error('图片还在上传，请稍候')
    publishing.value = true
    try {
      const created = await momentApi.publish({
        content: content.trim(),
        images: images.value.slice(),
        visibility,
        visibleUserIds: visibility === 'PARTIAL' ? visibleUserIds : []
      })
      moments.value = [normalize(created), ...moments.value]
      images.value = []
      return created
    } finally {
      publishing.value = false
    }
  }

  async function toggleLike(moment: Moment) {
    const result = await momentApi.toggleLike(moment.id)
    moment.likedByMe = result.liked
    moment.likeCount = result.likeCount
  }

  async function addComment(moment: Moment, content: string, parent?: MomentComment) {
    const created = await momentApi.comment(
      moment.id,
      content,
      parent ? parent.id : undefined,
      parent ? parent.author.id : undefined
    )
    moment.comments = moment.comments.concat({
      ...created,
      id: String(created.id),
      author: { ...created.author, id: String(created.author.id) }
    })
    return created
  }

  async function removeMoment(moment: Moment) {
    await momentApi.deleteMoment(moment.id)
    moments.value = moments.value.filter((item) => item.id !== moment.id)
  }

  async function removeComment(moment: Moment, comment: MomentComment) {
    await momentApi.deleteComment(moment.id, comment.id)
    moment.comments = moment.comments.filter((item) => item.id !== comment.id)
  }

  return {
    moments, nextBeforeId, loading, loadingMore, publishing, uploading, error, images,
    searchResults, searchActive, reports,
    loadFeed, uploadImage, removeImage, publish, search, report, loadReports, handleReport,
    toggleLike, addComment, removeMoment, removeComment
  }
})
