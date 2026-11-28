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

默认构建 base 为 `/hellochat-next/`，与旧前端 `/hellochat/` 并存：

```bash
VITE_BASE_PATH=/hellochat-next/ npm run build
cp -a dist/. /data/apps/hellochat-next/
```

最终切换时把 base 改为 `/hellochat/`，并更新 Nginx 的 `/hellochat/` 目录。

## 迁移状态

- 已完成：登录、主布局/路由、会话列表与消息收发（REST）、通讯录、设置
- 待迁移：朋友圈、AI 工作区、知识库、WebSocket 实时推送、文件/图片/红包
