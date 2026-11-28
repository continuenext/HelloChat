<script setup lang="ts">
import AppIcon from '@/shared/ui/AppIcon.vue'
</script>

<template>
  <section class="vue-page">
    <header class="page-head">
      <div><h1>朋友圈</h1><p>该模块将在下一批迁移到 Vue</p></div>
      <a class="btn-soft" href="/hellochat/#moments">暂时使用旧版</a>
    </header>
    <div class="page-body">
      <div class="migration-card">
        <AppIcon name="compass" />
        <h2>朋友圈迁移中</h2>
        <p>Feed、发布、点赞、评论、图片上传和通知会在聊天模块稳定后迁移。</p>
        <a class="btn-primary" href="/hellochat/#moments">打开旧版朋友圈</a>
      </div>
    </div>
  </section>
</template>
