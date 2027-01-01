<div align="center">
  <img src="./accets/banner.png" alt="Cognia — 自托管 RAG 知识库" />

  <h1>Cognia</h1>

  <p><strong>面向需要把数据留在自己服务器上的团队，提供自托管 Agentic RAG 知识库。</strong></p>

  <p>
    <a href="https://github.com/bao-cn/Cognia/releases"><img alt="Beta" src="https://img.shields.io/badge/status-beta-6ea8fe"></a>
    <a href="https://openjdk.org/projects/jdk/21/"><img alt="Java 21" src="https://img.shields.io/badge/Java-21-orange"></a>
    <a href="https://spring.io/projects/spring-boot"><img alt="Spring Boot 4.1" src="https://img.shields.io/badge/Spring%20Boot-4.1-6DB33F"></a>
    <a href="https://vuejs.org/"><img alt="Vue 3.5" src="https://img.shields.io/badge/Vue-3.5-42B883"></a>
    <a href="https://nextjs.org/"><img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000"></a>
    <a href="https://github.com/pgvector/pgvector"><img alt="pgvector" src="https://img.shields.io/badge/PostgreSQL-pgvector-336791"></a>
    <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-blue"></a>
  </p>

  <p><a href="README.md">English</a> · <strong>简体中文</strong></p>
</div>

> **Beta 状态。** Cognia 0.1.0-beta.1 是首次公开测试版本，接口、数据结构与迁移细节仍可能随版本变化。桌面包尚未签名，升级前请阅读 [Beta 发布说明](docs/beta-release.md) 与 [桌面端说明](cognia-ui/DESKTOP.md)。

## 简介

Cognia 把频道化文档、检索增强生成、模型接入、团队协作和运维后台整合为一个可自托管的系统。文档、向量、模型密钥、对象存储、SMTP、检索参数和提示词都在控制台维护，敏感密钥加密后存入数据库。

它适合需要 **数据不出域、模型可替换、知识按团队或项目隔离** 的场景：高校课题组、学生团队、初创公司与小型研发组织，不必再把五个 SaaS 拼成一套系统。

## 客户端与接入

Cognia 不只是一个浏览器页面。同一个账号、权限与频道会跟随你进入不同客户端：

- **网页端**：完整工作台，包含频道、检索、议题、控制台与系统管理。
- **桌面端**：支持 Windows、macOS 与 Linux，提供本地工作空间、本地 Skills、可校验的文件卡片和加密设备会话。桌面包由手动发布工作流构建，目前尚未签名或公证。
- **手机控制**：使用 Flutter 构建的 Android 与 iOS 客户端。手机扫描桌面端二维码后，可以下发任务、查看进度并审批高风险操作。手机不保存模型密钥，也不需要单独登录；桌面端需要保持运行。
- **MCP Server**：通过 OAuth 与 PKCE 向 Claude、Cursor 等 MCP 客户端开放频道、订阅和文件上传。管理员在控制台维护 OAuth 应用、用户同意与授权记录，客户端无需共享 Cognia 密码或 JWT。
- **群机器人**：飞书、钉钉与 QQ 机器人只在预先绑定的频道范围内检索问答，可选启用群成员与系统账号绑定及频道权限校验。

手机端、MCP 与群机器人的配置和安全说明见 [手机控制](cognia-mobile/README.md)、[MCP 接入](docs/MCP.md) 与 [群机器人](docs/BOTS.md)。

## 快速开始

### Docker Compose

前置条件：Docker 24+、Docker Compose v2，以及至少 4 GB 可用内存。

```bash
git clone https://github.com/bao-cn/Cognia.git
cd Cognia

cp .env.example .env
# 修改 .env 中的数据库、JWT、SETTINGS_SECRET、管理员和 S3 密码

docker compose up -d --build
```

首次构建完成后访问：

| 服务 | 地址 |
| --- | --- |
| Web 应用 | <http://localhost:8088> |
| API | <http://localhost:8080> |
| 对象存储控制台 | <http://localhost:9001> |
| PostgreSQL | `localhost:5432` |
| Redis | `localhost:6379` |

初始管理员由 `ADMIN_USERNAME` / `ADMIN_PASSWORD` 决定。对公网开放前务必修改；Compose 的兜底账号是 `admin / Admin@123`。

### 首次配置

1. **对象存储**：S3 Endpoint 填 `http://s3:9000`，Region 填 `us-east-1`，Bucket 填 `cognia`，账号密码使用 `.env` 中的 S3 配置；开启路径风格访问后执行连接测试。
2. **模型配置**：添加 OpenAI 兼容供应商，拉取模型并选择 Chat、Embedding 与可选的 Rerank 模型。Embedding 维度必须与现有向量索引一致。
3. **检索参数**：选择默认模型，调整切片、`top_k`、`top_n`、重排、上下文压缩与缓存策略。
4. **系统设置**：配置站点信息、注册策略、SMTP、上传限制、回收站留存期与计划任务。

> **预签名地址：** 浏览器无法解析容器内域名 `s3:9000`。生产环境请使用后端与浏览器都能访问的 S3 地址，或为对象存储配置反向代理。

### 可选：本地 Ollama

Ollama 默认不启动：

```bash
# .env
OLLAMA_BASE_URL=http://ollama:11434

docker compose --profile ollama up -d ollama
docker compose up -d backend
```

当 `OLLAMA_BASE_URL` 可达且系统中还没有 Ollama 供应商时，后端会自动创建并启用 `Ollama（本地）`。连接外部 Ollama 时，把 `OLLAMA_BASE_URL` 指向其地址并重启后端，或在控制台手动添加供应商。

常用命令：

```bash
docker compose logs -f backend   # 查看后端日志
docker compose ps                # 查看服务状态
docker compose down              # 停止，保留数据卷
docker compose down -v           # 停止并删除数据库/对象存储数据
```

### 本地开发

只启动基础设施：

```bash
docker compose up -d postgres redis s3 s3-init
```

后端（JDK 21）：

```bash
export DB_URL=jdbc:postgresql://localhost:5432/cognia
export DB_USERNAME=cognia
export DB_PASSWORD=<与 compose 一致>
export REDIS_HOST=localhost
./mvnw spring-boot:run
```

前端（Node 22 + pnpm 11）：

```bash
cd cognia-ui
corepack enable
pnpm install
pnpm dev
```

应用地址为 <http://localhost:5173>，Vite 会把 `/api` 代理到 `http://localhost:8080`。后端启动时会自动执行 `src/main/resources/db/releases` 中的 Flyway 迁移，无需手动建表。开发期的增量改动与正式发布的编号规则见[数据库版本管理](docs/database-migrations.md)。

## 功能

### 知识空间

- 个人频道与团队频道，支持公开/私密、成员角色、订阅与通知。
- 频道 **议题**：标签、指派人、Markdown 评论、引用回复、@ 提及、打开/关闭状态与邮件通知。
- 多级文件夹、频道归档、置顶、可寻址的文件夹 URL，以及网格/列表文件管理器。
- `README.md` 作为频道说明渲染，`AGENT.md` 注入频道助手上下文；二者不参与向量化，`assets/` 图片按相对路径解析。
- 支持 PDF、DOCX、XLSX、PPTX、Markdown、TXT、HTML、CSV、JSON；支持逐页 OCR、图片描述、结构优先分片和可选的图文双路向量检索，详见[文档解析与检索](docs/document-ingestion.md)。
- 删除默认进入回收站，支持恢复与永久删除；注销用户、解散团队后的文件由后台任务清理。

### 检索与对话

- PostgreSQL + pgvector，HNSW 索引，检索时按频道权限过滤。
- 关键词召回作为向量检索的补充；重排失败会写入 Trace，不会伪装成成功。
- SSE 流式输出、思考过程、Function Calling、`web_search` / `web_fetch`、行内引用与原文预览。
- Markdown 支持 Mermaid 图表、代码高亮与中文友好的加粗、斜体解析。
- 频道 `@` 提及、临时对话、归档、分叉、重新生成、编辑重发与消息级反馈。
- 上下文窗口管理、压缩阈值、语义缓存与检索缓存；输入框下方展示缓存命中率与上下文占用。

### 文档处理与模型

- 支持 OpenAI Chat / OpenAI Response / Anthropic Messages 协议；Ollama 可运行本地 LLM、Embedding 与 Rerank。
- 每个模型的可见性、上下文窗口、输出上限、视觉能力与思考档位均可配置。
- 持久化处理队列：解析与向量化分阶段执行，支持 Worker 租约、退避重试、死信重排与并发控制。
- Embedding 失败不会写入伪向量；健康度、重试与频道重建状态可在控制台查看。
- 图片可选先用视觉模型生成描述再 Embedding；未配置视觉模型时仅存储，不参与检索。

### 运维与安全

- 质量评估：按时间/反馈类型筛选点赞与点踩，查看 Query、上下文、回答、检索与工具调用 Trace。
- 审计日志、计划任务、SSE 在线通知与离线未读消息补发。
- 看板展示队列深度、失败率、Embedding 健康度、检索延迟、Token 消耗与缓存命中率。
- SMTP 配置、可编辑邮件模板与测试发信；频道与议题通知同时发送到邮箱和站内信。
- 邮箱验证码找回密码、TOTP 两步验证、OAuth/OIDC、账号绑定、设备会话、注册控制、Turnstile 与细粒度角色权限。
- 团队加入申请、频道管理员角色，以及对象存储、邮件、模型、检索与提示词的全后台自托管配置。

### 记忆

在「设置 → 记忆」中开启。默认关闭，关闭后保留已存内容并暂停引用和自动写入。临时对话不读写记忆。启用后，服务端会把相关记忆加入发给所选模型的上下文。

- 个人偏好适用于同一账号的所有工作空间。项目约定仅在指定工作空间内共用，任务进度跟随对话。删除工作空间会清除该空间专属的记忆。
- 在「管理我添加的记忆」中添加、编辑或删除手动记忆，也可以从桌面端的工作空间设置进入。自动记忆由系统维护。
- 研究模式提供 `memory_search`、`memory_append` 和 `memory_edit`。管理员可以在 Console 调整工具开关和记忆提示词。Agent 无权修改手动记忆。

## 架构

```mermaid
flowchart LR
    W[网页 / Electron 桌面端] -->|REST + SSE| A[Spring Boot]
    M[手机控制端] -->|加密中继| A
    X[MCP 客户端] -->|OAuth + Streamable HTTP| A
    B[飞书 / 钉钉 / QQ] -->|Webhook 回调| A
    A --> P[(PostgreSQL + pgvector)]
    A --> R[(Redis)]
    A --> S[(S3 object storage)]
    A --> Q[文档处理队列]
    Q --> W[解析 / 向量化 Worker]
    W --> P
    A -->|OpenAI 兼容| M[模型供应商]
    M --> O[Ollama / 云端 API]
    A -->|web_search / web_fetch| T[联网工具]
```

后端按 `system`、`rag`、`security`、`common` 分包。应用位于 `cognia-ui`（Vue 3、Vite、Tailwind CSS、shadcn-vue），产品宣传页位于 `cognia-web`（Next.js 静态导出），手机端位于 `cognia-mobile`（Flutter）。MCP OAuth 与手机中继端点同样由 Spring Boot 提供服务。

## 界面截图

<table>
  <tr>
    <td width="50%"><img src="./docs/screenshots/channel-file-manager.png" alt="频道文件管理器" /></td>
    <td width="50%"><img src="./docs/screenshots/channel-processing-retry.png" alt="文档处理记录与重试" /></td>
  </tr>
  <tr>
    <td align="center"><sub>频道文件管理器</sub></td>
    <td align="center"><sub>处理记录与重试</sub></td>
  </tr>
</table>

## 文档

| 文档 | 内容 |
| --- | --- |
| [`cognia-mobile`](cognia-mobile/README.md) | Android 和 iOS 手机扫码配对、下发和跟踪电脑任务 |
| [`docs/beta-release.md`](docs/beta-release.md) | 手动构建各平台安装包并发布 Beta 0.1.0 |
| [`docs/MCP.md`](docs/MCP.md) | 通过 OAuth 连接 MCP Server，管理订阅、频道和文件上传 |
| [`docs/API.md`](docs/API.md) | REST API 参考与请求示例 |
| [`cognia-web/README.md`](cognia-web/README.md) | 宣传页开发、SEO 与部署 |
| [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) | 第三方组件与许可证 |
| [`LICENSE`](LICENSE) | MIT 许可证 |

## 配置

Cognia 的环境变量只负责启动引导。对象存储、模型供应商、检索参数、提示词、SMTP、注册策略与计划任务都存入数据库，并在控制台维护。

| 变量 | 用途 |
| --- | --- |
| `DB_NAME`、`DB_USER`、`DB_PASSWORD` | Compose 使用的 PostgreSQL 数据库 |
| `DB_URL`、`DB_USERNAME`、`DB_PASSWORD` | 后端直接覆盖数据源 |
| `REDIS_HOST`、`REDIS_PORT` | Redis 连接 |
| `JWT_SECRET` | JWT 签名密钥，至少 32 字节 |
| `SETTINGS_SECRET` | 数据库密钥加密主密钥；变更后旧密钥无法解密 |
| `APP_ENV` | `development`（默认）或 `production`；生产环境会隐藏本地回调提示 |
| `ADMIN_USERNAME`、`ADMIN_PASSWORD`、`ADMIN_EMAIL` | 初始管理员 |
| `CORS_ALLOWED_ORIGINS` | 允许直接访问 API 的前端来源 |
| `OLLAMA_BASE_URL` | 可选，本地或外部 Ollama 地址 |
| `INIT_DATA_ENABLED` | 初始化角色、权限、管理员与默认数据 |
| `APP_TIME_ZONE` | 默认展示时区 |

完整 Compose 配置见 [`.env.example`](.env.example)。不要提交真实凭据。

## 项目结构

```text
src/main/java/bao/gabriel/cognia/
  system/    用户、团队、频道、设置、通知、审计、存储、邮件、任务
  rag/       模型、检索、对话、工具、缓存、反馈、文档处理队列
  security/  JWT、会话、权限、Turnstile
  common/    响应封装、异常、加密、文档解析、OCR、切片
src/main/resources/db/releases    Flyway 数据库迁移
cognia-ui/                         Vue 3 应用与桌面端打包
cognia-web/                        Next.js 产品宣传页（静态导出）
cognia-mobile/                     Flutter Android / iOS 客户端
docs/                              API 参考与截图
docker-compose.yml                 本地 / 单机部署
```

## 构建与测试

```bash
./mvnw -DskipTests compile                      # 后端编译
./mvnw test                                     # 后端测试
cd cognia-ui && pnpm build                      # 类型检查 + 前端构建
cd cognia-web && npm install && npm run build   # 宣传页静态导出到 out/
cd cognia-mobile && flutter analyze && flutter test  # Flutter 手机端
```

桌面端打包：

```bash
cd cognia-ui
pnpm dist:desktop
```

手动触发 `Cognia Beta 0.1.0` 工作流还会构建 Android APK、未签名 iOS IPA 与后端 JAR，并发布带 `SHA256SUMS.txt` 的 GitHub Pre-release，详见 [Beta 发布说明](docs/beta-release.md)。

许可证与第三方声明会随桌面端构建一起分发。

## 安全说明

- 对公网开放前，替换所有默认密钥与管理员密码。
- 不要提交 `.env`、模型 API Key、对象存储凭据或访问令牌。
- 在控制台收紧上传类型、文件大小、回收站留存期与团队权限。
- 公网部署请在应用前增加 HTTPS 与认证，避免直接暴露 PostgreSQL、Redis、对象存储端口。
- OAuth、OIDC、MCP OAuth 与两步验证默认按需开启，未配置时不会暴露入口。
- 手机配对使用短时二维码凭据与加密中继；不要把未启用 TLS 的后端端口发布到公网。
- 机器人 Webhook 与 MCP 端点应放在反向代理之后，并限制请求体大小与访问频率。

## 贡献

欢迎提交 Issue 与 Pull Request。较大的改动建议先开 Issue 讨论设计，再开始实现。提交 PR 时请保持范围聚焦，附上相关构建/测试结果，不要提交凭据或生成数据。

## 致谢

Cognia 建立在以下开源项目之上：

- [Spring Boot](https://spring.io/projects/spring-boot) — 后端框架
- [Vue.js](https://vuejs.org/) 与 [shadcn-vue](https://www.shadcn-vue.com/) — 应用界面
- [Next.js](https://nextjs.org/) 与 [Tailwind CSS](https://tailwindcss.com/) — 产品宣传页
- [Electron](https://www.electronjs.org/) — 桌面端外壳
- [Flutter](https://flutter.dev/) 与 [shadcn_flutter](https://pub.dev/packages/shadcn_flutter) — 手机客户端
- [PostgreSQL](https://www.postgresql.org/) 与 [pgvector](https://github.com/pgvector/pgvector) — 关系存储与向量检索
- 自托管部署使用 S3 兼容对象存储
- [Ollama](https://ollama.com/) — 本地模型运行时

完整清单见 [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)。

## 许可证

[MIT](LICENSE) © Cognia contributors
