# HelloChat Web (Vue 3)

Vue 3 + Vite + TypeScript + Pinia + Vue Router 的新前端，按 feature 拆分，替代旧的单文件 `frontend/js/app.js`。

## 开发

```bash
cd frontend-vue
npm install
npm run dev      # http://127.0.0.1:5174，代理 /api 和 /ws 到本机后端
npm run typecheck
npm run build
```

## 目录

```text
src/
  app/          # 路由、布局
  features/     # auth / chat / contacts / moments / ai / knowledge / settings
  shared/       # api(http)、realtime、ui、composables、utils
  styles/       # 设计变量/基础样式（当前复用旧站样式，后续逐步拆分）
```

## 部署

默认构建 base 为 `/hellochat/`；旧前端保留在 `/hellochat-legacy/` 可回退：

```bash
npm run build
cp -a dist/. /data/apps/hellochat/
```

Nginx `/hellochat/` 指向 `/data/apps/hellochat`，`/hellochat-legacy/` 指向旧版目录。

## 迁移状态

- 已完成：登录、主布局/路由、会话列表与消息收发、WebSocket 实时推送、通讯录、设置
- 已完成：AI 多会话、SSE 流式回答、停止生成、Markdown、引用、反馈、重新生成、知识库范围选择、AI 设置
- 已完成：朋友圈、知识库树/上传/重建索引、聊天图片/文件、红包创建/领取、移动端列表/详情切换
- 已完成：群管理（创建/成员/角色/禁言/邀请/入群申请/转让/解散/头像/上限）、通知中心与深链、消息撤回/引用/转发/多选/收藏、朋友圈部分可见/搜索/举报/审核、知识库版本/ACL/移动、好友标签、钱包/设置

## 仍待完成

- Playwright 全量浏览器 E2E（当前只有 typecheck/build/Vitest）
- 消息全文搜索（依赖 Elasticsearch，按计划暂缓）
- 音视频通话（M4，未开始）
