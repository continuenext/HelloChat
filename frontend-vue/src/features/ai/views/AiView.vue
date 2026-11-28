<script setup lang="ts">
import AppIcon from '@/shared/ui/AppIcon.vue'
</script>

<template>
  <section class="vue-page">
    <header class="page-head">
      <div><h1>AI 助手</h1><p>多会话、流式回答、知识库范围</p></div>
      <a class="btn-soft" href="/hellochat/#ai">暂时使用旧版</a>
    </header>
    <div class="page-body">
      <div class="migration-card">
        <AppIcon name="spark" />
        <h2>AI 工作区迁移中</h2>
        <p>会迁移会话列表、SSE 流式回答、停止生成、Markdown、引用、反馈、重新生成和知识库范围选择。</p>
        <a class="btn-primary" href="/hellochat/#ai">打开旧版 AI 助手</a>
      </div>
    </div>
  </section>
</template>
