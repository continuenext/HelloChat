# HelloChat

> 企业级即时通讯系统实战项目 · 高并发 / 分布式 / AI Agent
> 渐进式开发：每个里程碑都产出可运行、可演示的版本。

---

## 当前状态

| 项目 | 状态 |
|------|------|
| 需求文档 | ✅ v0.1（`docs/requirements.md`） |
| 架构设计 | ✅ v0.1（`docs/architecture.md`） |
| 模块划分 | ✅ v0.1（`docs/modules.md`） |
| Web 前端原型 | ✅ 已完成并部署 |
| 后端骨架 | ✅ M0：Maven 多模块 + Docker Compose + 认证/用户接口 |
| M1 单聊闭环 | ✅ 好友 / 拉黑 / 单聊 / WebSocket 实时消息 / ACK / 离线同步 / 前端接入 |
| M2 群聊与通知 | ✅ 建群 / 成员管理 / 群角色 / 群消息 / 通知中心（ES 搜索待后续） |
| M2.5 高可用基座 | ✅ WS 多实例路由 / 跨实例推送 / 限流 / 热消息缓存 / Prometheus 指标 |
| M3 朋友圈与红包 | ✅ 朋友圈 Feed / 点赞评论 / 红包 Lua 原子领取 / Transactional Outbox |
| M3.5 钱包与资金闭环 | ✅ 钱包余额 / 演示充值 / 发红包扣款 / 领取入账 / 过期退款 / 定时对账（Kafka 待后续） |
| M3.6 规则与文件 | ✅ 红包权限规则 / 发送时成员快照 / 定时任务分布式锁 / 后端代理 MinIO 图片上传 |
| M3.7 会话安全 | ✅ 30 分钟空闲退出 / 切页校验 / 多标签同步 / refresh 24h + 绝对会话 7 天 / WS 重鉴权 |
| M3.8 聊天附件/朋友圈增强 | ✅ 聊天图片/文件 / 朋友圈通知 / 举报 / 内容审核 / Feed 缓存 |
| M5 AI 基础 | ✅ Spring AI + LangChain4j RAG/Skills/记忆 + DeepSeek 真实对话；MCP/流式输出待补 |
| 安全基线 | ✅ 见 `docs/security.md`（含待处理风险） |

### Web 客户端

访问地址：

```
http://<服务器公网IP>/hellochat/
```

演示账号：`demo001 / demo123456`，也可以注册新账号（用户名 3-32 位字母/数字/下划线，密码至少 6 位）。红包使用演示钱包，先到“设置 → 钱包”充值。

已对接真实后端：

- 登录 / 注册（JWT 双令牌，自动刷新；30 分钟无操作自动退出）
- 会话列表、单聊、历史消息、未读数
- 好友搜索、好友申请、接受/拒绝、删除好友、拉黑
- WebSocket 实时收发、ACK / 送达 / 已读回执、断线重连
- 离线消息增量同步
- 群聊：创建群、邀请成员、群公告、群主/管理员角色、移除成员、退群
- 通知中心：好友申请/通过、群邀请/移出、朋友圈发布/点赞/评论通知，WebSocket 实时提醒
- 朋友圈：发布 / 好友时间线 / 点赞 / 评论 / 删除 / 可见性 / 游标分页 / 最多 9 张图片 / 举报 / 敏感词审核
- 聊天消息：文本、红包、图片、文件；图片/文件经后端鉴权上传
- 红包：群内发普通/拼手气红包、抢红包、领取详情，消息卡片与实时推送；单聊仅普通红包
- 钱包：余额、演示充值、红包扣款、领取入账、过期退款
- AI 助手：Spring AI ChatClient + LangChain4j RAG + Skills + Redis 记忆；模型不可用时返回明确降级提示

仍为本地演示/待接入：

- 语音/视频呼叫界面（M4，当前仅交互演示）
- AI 真实回答依赖可用的 OpenAI 兼容模型和额度
- 消息全文搜索（Elasticsearch，后续）

---

## 目录结构

```
HelloChat/
├── README.md
├── docs/
│   ├── requirements.md    # 需求文档
│   ├── architecture.md    # 架构设计
│   ├── modules.md         # 模块划分与开发指南
│   ├── production-architecture.md # 生产高可用/容量/部署方案
│   └── security.md        # 安全基线与上线检查清单
├── frontend/              # Web 客户端（原生 HTML/CSS/JS，无构建依赖）
│   ├── index.html
│   ├── css/style.css
│   └── js/
│       ├── api.js         # API 客户端 + JWT 自动刷新
│       ├── ws.js          # WebSocket 客户端 + 心跳/重连
│       └── app.js         # UI 与业务逻辑
├── scripts/
│   └── deploy-demo.sh     # 部署原型到 Nginx
└── backend/               # JDK 21 + Spring Boot 3.4.5
    ├── pom.xml            # 父 POM
    ├── docker-compose.yml # MySQL / Redis / MinIO
    ├── scripts/           # dev-up / dev-down / start-app / stop-app
    ├── hellochat-common/  # 统一响应、错误码、异常、traceId、用户上下文
    ├── hellochat-user/    # 用户资料、用户搜索
    ├── hellochat-auth/    # 注册登录、JWT、Spring Security
    ├── hellochat-contact/ # 好友申请、好友关系、黑名单
    ├── hellochat-message/ # 会话、消息、会话级 seq、幂等、未读、离线同步
    ├── hellochat-group/   # 群组、群成员、角色、群公告
    ├── hellochat-notify/  # 站内通知持久化与通知中心
    ├── hellochat-outbox/  # Transactional Outbox、SKIP LOCKED 派发、重试/死信
    ├── hellochat-wallet/  # 钱包余额、流水、充值、对账
    ├── hellochat-file/    # 图片上传、MinIO 内网存储、只读内容接口
    ├── hellochat-redpacket/ # 红包创建、Redis Lua 领取、退款
    ├── hellochat-moment/  # 朋友圈、好友 Feed、点赞、评论、举报、Feed 缓存
    ├── hellochat-ai/      # Spring AI ChatClient、LangChain4j RAG、Skills、记忆
    ├── hellochat-realtime/ # Netty WebSocket、ACK、推送、通知推送
    └── hellochat-app/     # 启动模块、配置、Flyway 迁移
```

---

## 前端部署

```bash
# 以 root 执行，自动复制到 Nginx 目录并 reload
bash scripts/deploy-demo.sh
```

Nginx 配置位于 `/etc/nginx/conf.d/default.conf` 的 `/hellochat/` location。

---

## 后端快速开始（开发环境）

环境要求：**JDK 21**、Maven 3.9+、Docker Compose v2（本机已安装于 `/opt/jdk21`、`/opt/maven`）。

```bash
cd backend

# 1. 启动 MySQL / Redis / MinIO
bash scripts/dev-up.sh

# 2. 构建并后台启动应用（首次会自动 mvn package）
bash scripts/start-app.sh

# 3. 健康检查
curl http://127.0.0.1:8080/actuator/health

# 4. 端到端测试
node scripts/auth-session-e2e.mjs # 会话安全：轮换/登出/refresh TTL（9/9）
bash scripts/e2e-m1.sh        # REST：好友 / 单聊 / 幂等 / 未读 / 拉黑（23/23）
node scripts/ws-e2e.mjs       # WebSocket：ACK / PUSH / 送达 / 已读 / 心跳 / 离线同步（17/17）
node scripts/group-e2e.mjs    # 群聊+通知：建群/群消息/角色/移除/通知（36/36）
node scripts/hot-cache-e2e.mjs # 热消息缓存命中（5/5）
node scripts/redpacket-e2e.mjs # 红包并发+钱包扣款/入账（24/24）
node scripts/redpacket-rules-e2e.mjs # 红包权限/成员快照/单聊规则（14/14）
node scripts/wallet-e2e.mjs   # 钱包退款+对账+并发扣款（22/22，需要 Docker MySQL）
node scripts/file-e2e.mjs     # 图片上传/读取/朋友圈图片（11/11）
node scripts/chat-attachment-e2e.mjs # 聊天图片/文件消息（9/9）
node scripts/moment-e2e.mjs   # 朋友圈可见性/点赞/评论/分页（20/20）
node scripts/moment-social-e2e.mjs # 朋友圈通知/举报/审核/缓存（10/10）
node scripts/ai-e2e.mjs       # AI 状态/RAG/对话/记忆/审核（8/8；真实模型需配置）

# 5. 多实例 / 压测（开发验证用）
#    第二个实例示例：
#    SERVER_PORT=8082 REALTIME_PORT=8083 REALTIME_INSTANCE_ID=gw2 \
#      java -Xmx320m -jar hellochat-app/target/hellochat-app.jar
node scripts/cluster-ws-e2e.mjs  # 跨网关消息/回执/通知（7/7）
COUNT=400 CONCURRENCY=20 node scripts/load-ws.mjs  # 单机基线
```

> 高可用/容量/故障降级与生产部署建议见 `docs/production-architecture.md`。

> 后端只监听 `127.0.0.1:8080`（REST）与 `127.0.0.1:8081`（WebSocket），不对公网直接暴露；由 Nginx 通过 `/api` 与 `/ws` 反向代理对外服务。

| 组件 | 地址 | 账号 |
|------|------|------|
| MySQL | 127.0.0.1:3307 | hellochat / hellochat123（库 hellochat） |
| Redis | 127.0.0.1:6379 | 无密码 |
| MinIO | http://127.0.0.1:9005（console 9006） | hellochat / hellochat123 |
| 后端 API | http://127.0.0.1:8080 | — |

停止：`bash scripts/stop-app.sh`、`bash scripts/dev-down.sh`（保留数据卷）。

### AI 配置

`backend/.env`（已 gitignore，`start-app.sh` 会自动加载）：

```bash
# Chat：DeepSeek（OpenAI 兼容）
AI_API_KEY=你的 DeepSeek Key
AI_BASE_URL=https://api.deepseek.com
AI_CHAT_MODEL=deepseek-chat

# Embedding：DashScope（与聊天 Key 分开）
AI_EMBEDDING_API_KEY=你的 DashScope Key
AI_EMBEDDING_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
AI_EMBEDDING_MODEL=text-embedding-v4
AI_ENABLED=true
```

> 已验证 DeepSeek `deepseek-chat` 真实回答、LangChain4j RAG 检索和 Redis 会话记忆。未配置 Key 时会返回明确降级提示，不会假装回答。MCP 和流式输出仍待补。

### 已实现接口（M0–M3.8）

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/v1/auth/register` | 注册，返回双令牌 |
| POST | `/api/v1/auth/login` | 登录，返回双令牌 |
| POST | `/api/v1/auth/refresh` | 刷新令牌（旧 refresh token 立即失效） |
| POST | `/api/v1/auth/logout` | 登出（access token 加入 Redis 黑名单） |
| GET | `/api/v1/users/me` | 当前用户资料 |
| PATCH | `/api/v1/users/me` | 修改昵称 / 签名 / 头像 |
| GET | `/api/v1/users/search?keyword=` | 按用户名 / 昵称搜索 |
| POST | `/api/v1/friends/requests` | 发送好友申请 |
| GET | `/api/v1/friends/requests` | 待处理的好友申请 |
| POST | `/api/v1/friends/requests/{id}/accept` | 接受申请 |
| POST | `/api/v1/friends/requests/{id}/reject` | 拒绝申请 |
| GET | `/api/v1/friends` | 好友列表 |
| DELETE | `/api/v1/friends/{userId}` | 删除好友 |
| GET | `/api/v1/blacklist` | 黑名单 |
| POST/DELETE | `/api/v1/blacklist/{userId}` | 拉黑 / 解除 |
| POST | `/api/v1/conversations/single` | 创建（或获取）单聊会话 |
| GET | `/api/v1/conversations` | 会话列表（含未读数、最后一条消息） |
| GET | `/api/v1/conversations/{id}/messages` | 历史消息（`beforeSeq` 游标分页） |
| GET | `/api/v1/conversations/{id}/sync` | 离线增量同步（`afterSeq`） |
| POST | `/api/v1/conversations/{id}/messages` | 发送消息（`clientMsgId` 幂等） |
| POST | `/api/v1/conversations/{id}/read` | 上报已读 seq |
| POST | `/api/v1/groups` | 创建群聊 |
| GET | `/api/v1/groups` | 我的群列表 |
| GET | `/api/v1/groups/{id}` | 群详情 + 成员 |
| GET | `/api/v1/groups/conversation/{conversationId}` | 按会话查群详情 |
| PATCH | `/api/v1/groups/{id}` | 修改群名称 / 公告 |
| POST | `/api/v1/groups/{id}/members` | 邀请成员 |
| DELETE | `/api/v1/groups/{id}/members/{userId}` | 移除成员 / 退群 |
| PATCH | `/api/v1/groups/{id}/members/{userId}/role` | 设置管理员 / 取消 |
| GET | `/api/v1/notifications` | 通知列表 |
| GET | `/api/v1/notifications/unread-count` | 未读通知数 |
| POST | `/api/v1/notifications/read-all` | 全部已读 |
| POST | `/api/v1/moments` | 发布朋友圈（`visibility`: PUBLIC/FRIENDS/PRIVATE） |
| GET | `/api/v1/moments/feed?beforeId=&limit=` | 好友动态时间线（id 游标分页） |
| DELETE | `/api/v1/moments/{id}` | 删除自己的动态 |
| POST | `/api/v1/moments/{id}/like` | 点赞 / 取消点赞（幂等切换） |
| POST | `/api/v1/moments/{id}/comments` | 评论 |
| POST | `/api/v1/moments/{id}/report` | 举报动态 |
| POST | `/api/v1/ai/chat` | AI 对话（Spring AI + LangChain4j RAG） |
| GET | `/api/v1/ai/history?sessionId=` | AI 会话记忆 |
| GET | `/api/v1/ai/search?q=` | 知识库检索 |
| POST | `/api/v1/ai/knowledge` | 写入知识库（当前内存向量库） |
| GET | `/api/v1/ai/status` | AI/RAG 状态 |
| GET | `/api/v1/wallet` | 钱包余额（首次访问自动创建） |
| GET | `/api/v1/wallet/ledger?beforeId=&limit=` | 钱包流水 |
| POST | `/api/v1/wallet/recharge` | 演示充值（生产必须关闭） |
| POST | `/api/v1/redpackets` | 发红包（`clientRequestId` 幂等，扣发送者钱包） |
| POST | `/api/v1/redpackets/{id}/claim` | 抢红包（Redis Lua 原子扣减） |
| GET | `/api/v1/redpackets/{id}` | 红包详情、领取记录与退款金额 |
| POST | `/api/v1/files/upload` | 鉴权上传图片（multipart，最大 5MB） |
| GET | `/api/v1/files/content?key=` | 读取 moments/avatars 图片 |
| WS | `/ws?token=<accessToken>` | 实时消息 + NOTIFY 通知推送 |
| GET | `/actuator/health` | 健康检查 |

快速验证：

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"username":"demo001","password":"demo123456","nickname":"演示用户"}'
```

> 数据库迁移由 Flyway 管理（`hellochat-app/src/main/resources/db/migration`），当前表：用户/认证、好友/黑名单、会话/消息、群组、通知、`hc_outbox_event`、`hc_wallet` / `hc_wallet_ledger`、`hc_red_packet` / `hc_red_packet_record`、`hc_moment` / `hc_moment_like` / `hc_moment_comment`。
> 默认 JWT 密钥和数据库密码仅用于开发环境，生产部署必须通过环境变量覆盖（`JWT_SECRET`、`DB_USERNAME`、`DB_PASSWORD`）。

---

## 技术规划（摘要）

| 领域 | 选型 |
|------|------|
| 后端 | Java 21 · Spring Boot 3.4.5 · Maven 多模块（模块化单体） |
| AI | Spring AI 1.0（ChatClient）· LangChain4j 1.1（RAG/Embedding） |
| 实时通信 | Netty · WebSocket · 多级 ACK |
| 存储 | MySQL 8 · Redis 7 · MinIO |
| 异步与搜索（阶段 2） | Transactional Outbox（已落地）· Kafka · Elasticsearch |
| 服务治理（拆分后） | Nacos · Spring Cloud Gateway |
| AI | Spring AI 1.0 · LangChain4j 1.1 · RAG · Skills · Redis 记忆 |
| 高可用 | Redis 路由 + Pub/Sub 跨实例推送 · 应用层限流 · 热消息缓存 · Prometheus 指标 |
| 音视频 | WebRTC（1v1 P2P）→ SFU（群通话） |
| 部署 | Docker Compose · GitHub Actions CI/CD |

---

## 开发路线

| 里程碑 | 内容 |
|--------|------|
| M0 | 需求 / 架构 / 前端原型 / 后端骨架 |
| M1 | 认证、好友、单聊、WebSocket、ACK、离线消息 |
| M2 | ✅ 群聊、成员管理、通知中心（消息全文搜索待后续） |
| M2.5 | ✅ WS 多实例路由、跨实例推送、限流、热缓存、指标、双实例验证 |
| M3 | ✅ 朋友圈、红包（Lua + Outbox） |
| M3.5 | ✅ 钱包、充值、退款、对账；Kafka、真实支付、ES 搜索待后续 |
| M3.6 | ✅ 红包规则补强、发送时成员快照、定时任务锁、图片上传 |
| M3.7 | ✅ 空闲退出、切页校验、多标签同步、绝对会话上限、WS 重鉴权 |
| M3.8 | ✅ 聊天图片/文件、朋友圈通知/举报/审核/Feed 缓存 |
| M4 | 1v1 语音 / 视频（WebRTC + TURN） |
| M5 | ✅ AI 基础链路（Spring AI + LangChain4j RAG/Skills/记忆 + DeepSeek）；MCP/流式待补 |
| M6 | 高可用、压测、监控、CI/CD、上线演练 |

详细说明见 `docs/requirements.md` 第 6 节。
