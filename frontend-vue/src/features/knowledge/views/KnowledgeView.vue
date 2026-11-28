<script setup lang="ts">
import AppIcon from '@/shared/ui/AppIcon.vue'
</script>

<template>
  <section class="vue-page">
    <header class="page-head">
      <div><h1>知识库</h1><p>文件夹、文档、版本与权限</p></div>
      <a class="btn-soft" href="/hellochat/#knowledge">暂时使用旧版</a>
    </header>
    <div class="page-body">
      <div class="migration-card">
        <AppIcon name="book" />
        <h2>知识库迁移中</h2>
        <p>会迁移文件夹树、上传、移动、切片、版本、ACL 和对话范围选择。</p>
        <a class="btn-primary" href="/hellochat/#knowledge">打开旧版知识库</a>
      </div>
    </div>
  </section>
</template>
