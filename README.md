<div align="center">
  <img src="./accets/banner.png" alt="Cognia — self-hosted RAG knowledge base" />

  <h1>Cognia</h1>

  <p><strong>A self-hosted Agentic RAG knowledge base for teams that need their data to stay home.</strong></p>

  <p>
    <a href="https://github.com/bao-cn/Cognia/releases"><img alt="Beta" src="https://img.shields.io/badge/status-beta-6ea8fe"></a>
    <a href="https://openjdk.org/projects/jdk/21/"><img alt="Java 21" src="https://img.shields.io/badge/Java-21-orange"></a>
    <a href="https://spring.io/projects/spring-boot"><img alt="Spring Boot 4.1" src="https://img.shields.io/badge/Spring%20Boot-4.1-6DB33F"></a>
    <a href="https://vuejs.org/"><img alt="Vue 3.5" src="https://img.shields.io/badge/Vue-3.5-42B883"></a>
    <a href="https://nextjs.org/"><img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000"></a>
    <a href="https://github.com/pgvector/pgvector"><img alt="pgvector" src="https://img.shields.io/badge/PostgreSQL-pgvector-336791"></a>
    <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-blue"></a>
  </p>

  <p><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a></p>
</div>

> **Beta status.** Cognia 0.1.0-beta.1 is an early public beta. APIs, data structures and migration details may still change between releases. Desktop packages are unsigned; see the [beta release guide](docs/beta-release.md) and [desktop notes](cognia-ui/DESKTOP.md) before upgrading.

## Description

Cognia combines channel-based document management, retrieval-augmented generation, model providers, team collaboration and an operations console in one self-hosted system. Documents, vectors, model credentials, object storage, SMTP, retrieval settings and prompts are managed from the admin console; secrets are encrypted before being written to the database.

It is built for universities, student teams, startups and small engineering organizations that need **data residency, replaceable models and knowledge isolated by team or project** — without stitching together five different SaaS products.

## Clients and integrations

Cognia is more than a browser tab. The same account, permissions and channels follow you across clients:

- **Web** — the full workspace: channels, retrieval, issues, console and administration.
- **Desktop** — Windows, macOS and Linux builds with a local workspace, local skills, verifiable file cards and encrypted device sessions. Desktop builds are produced by the manual release workflow and are currently unsigned.
- **Mobile control** — Android and iOS companion built with Flutter. Scan a QR code from the desktop app to send tasks, follow progress and approve risky operations. The phone does not store model credentials or need a separate login; the desktop app must stay running.
- **MCP server** — expose channels, subscriptions and file uploads to MCP clients such as Claude or Cursor through OAuth with PKCE. Administrators manage OAuth clients, consent and grants in the console; no Cognia password or JWT is shared with the client.
- **Group bots** — Feishu, DingTalk and QQ bots answer inside a fixed set of bound channels, with optional member-to-account binding and per-channel permissions.

See [Mobile control](cognia-mobile/README.md), [MCP server](docs/MCP.md) and [Group bots](docs/BOTS.md) for setup and security details.

## Quick start

### Docker Compose

Requirements: Docker 24+, Docker Compose v2 and at least 4 GB of available memory.

```bash
git clone https://github.com/bao-cn/Cognia.git
cd Cognia

cp .env.example .env
# Set database, JWT, SETTINGS_SECRET, admin and S3 credentials in .env

docker compose up -d --build
```

Once the first build finishes:

| Service | URL |
| --- | --- |
| Web app | <http://localhost:8088> |
| API | <http://localhost:8080> |
| Object storage console | <http://localhost:9001> |
| PostgreSQL | `localhost:5432` |
| Redis | `localhost:6379` |

The initial admin account comes from `ADMIN_USERNAME` / `ADMIN_PASSWORD`. Change it before exposing the stack. The Compose fallback is `admin / Admin@123`.

### First-run checklist

1. **Object storage** — S3 endpoint `http://s3:9000`, region `us-east-1`, bucket `cognia`, credentials from `.env`; enable path-style access, then run the connection test.
2. **Models** — add an OpenAI-compatible provider, fetch models and choose a chat model, embedding model and optional reranker. The embedding dimension must match the existing vector index.
3. **Retrieval** — choose the default models, chunking, `top_k`, `top_n`, reranking, context compression and cache behavior.
4. **System settings** — configure site details, registration policy, SMTP, upload rules, recycle-bin retention and scheduled tasks.

> **Presigned URLs:** browsers cannot resolve the container-only hostname `s3:9000`. In production, use an S3 endpoint reachable by both the backend and the browser, or put object storage behind a reverse proxy.

### Optional: local Ollama

Ollama is not started by default:

```bash
# .env
OLLAMA_BASE_URL=http://ollama:11434

docker compose --profile ollama up -d ollama
docker compose up -d backend
```

When `OLLAMA_BASE_URL` is reachable and no Ollama provider exists, the backend creates and enables an `Ollama (local)` provider automatically. To use an external Ollama instance, point `OLLAMA_BASE_URL` at it and restart the backend, or add the provider manually in the console.

Useful commands:

```bash
docker compose logs -f backend   # follow backend logs
docker compose ps                # service status
docker compose down              # stop, keep volumes
docker compose down -v           # stop and delete database/object-storage data
```

### Local development

Start only the infrastructure:

```bash
docker compose up -d postgres redis s3 s3-init
```

Backend (JDK 21):

```bash
export DB_URL=jdbc:postgresql://localhost:5432/cognia
export DB_USERNAME=cognia
export DB_PASSWORD=<same as compose>
export REDIS_HOST=localhost
./mvnw spring-boot:run
```

Frontend (Node 22 + pnpm 11):

```bash
cd cognia-ui
corepack enable
pnpm install
pnpm dev
```

The app runs at <http://localhost:5173>; Vite proxies `/api` to `http://localhost:8080`. The backend applies Flyway migrations from `src/main/resources/db/releases` on startup, so no manual migration is required. Keep pending, repeatable changes in `R__development.sql`. Only major and minor releases with schema changes get a new numbered script. See [database migrations](docs/database-migrations.md).

## Features

### Knowledge spaces

- Personal and team channels with public/private visibility, roles, subscriptions and notifications.
- Channel **issues (议题)** with labels, assignees, Markdown comments, quote replies, @mentions, open/close state and email notifications.
- Multi-level folders, channel archive, pinning, URL-addressable folder paths and a grid/list file manager.
- `README.md` is rendered as channel documentation; `AGENT.md` is injected into the channel's assistant context. Neither is vectorized, and `assets/` images are resolved automatically.
- PDF, DOCX, XLSX, PPTX, Markdown, TXT, HTML, CSV and JSON ingestion; page-level OCR, optional image captions, structure-aware chunking and hybrid text/image vector retrieval. See [ingestion notes (Chinese)](docs/document-ingestion.md).
- Recycle-bin-first deletion with restore and permanent-delete flows. Account deletion and team dissolution are handled by background cleanup jobs.

### Retrieval and chat

- PostgreSQL + pgvector, HNSW indexing and permission-aware retrieval across channels.
- Keyword recall as a complement to vector search; reranker failures are surfaced in traces instead of being reported as success.
- SSE streaming, reasoning output, function calling, `web_search` / `web_fetch`, inline citations and source previews.
- Markdown rendering with Mermaid diagrams, syntax-highlighted code and CJK-friendly emphasis handling.
- Channel mentions, temporary chats, archives, fork/regenerate/edit-and-resend and message-level feedback.
- Context-window management, compression thresholds, semantic cache and retrieval cache, with cache hit rate and context usage shown in the composer.

### Ingestion and models

- OpenAI Chat / OpenAI Response / Anthropic Messages protocols; Ollama for local LLMs, embeddings and reranking.
- Per-model visibility, context window, output limit, vision support and reasoning levels.
- Durable ingestion queue with separate parse/embed stages, worker leases, backoff, dead-letter requeue and configurable concurrency.
- Embedding failures never write fake vectors; health, retries and channel-level rebuild status are visible in the console.
- Optional vision captions for images before embedding. Without a vision model, images are stored but excluded from retrieval.

### Operations and security

- Quality review for thumbs-up/down feedback with query, context, answer, retrieval and tool-call traces.
- Audit log, scheduled tasks, online SSE notifications and offline inbox replay.
- Dashboard for queue depth, failures, embedding health, retrieval latency, token usage and cache hit rate.
- SMTP configuration, editable mail templates and test delivery; channel and issue notifications fan out to email and in-app inbox.
- Email-verification password reset, TOTP two-factor authentication, OAuth/OIDC providers, account linking, device sessions, registration controls, Turnstile and granular role permissions.
- Team join requests, channel admin roles and self-hosted configuration for object storage, mail, models, retrieval and prompts.

### Memory

Opt in under **Settings → Memory**. Switching memory off retains saved notes and stops recall and automatic writes. Temporary chats skip both. When enabled, the server includes relevant notes in requests to the selected model.

- Personal preferences apply across the account. Project conventions stay in their workspace and task progress follows its conversation. Deleting a workspace clears its workspace-specific notes.
- Manage your own notes in Settings or desktop workspace settings. Automatic notes are maintained by the system.
- Research mode offers `memory_search`, `memory_append` and `memory_edit`. Administrators can configure the tools and prompts in Console. Agents cannot change manual notes.

## Architecture

```mermaid
flowchart LR
    W[Web / Electron desktop] -->|REST + SSE| A[Spring Boot]
    M[Mobile companion] -->|encrypted relay| A
    X[MCP clients] -->|OAuth + Streamable HTTP| A
    B[Feishu / DingTalk / QQ] -->|webhook callbacks| A
    A --> P[(PostgreSQL + pgvector)]
    A --> R[(Redis)]
    A --> S[(S3 object storage)]
    A --> Q[Ingestion queue]
    Q --> W[Parse / embed workers]
    W --> P
    A -->|OpenAI-compatible| M[Model providers]
    M --> O[Ollama / cloud APIs]
    A -->|web_search / web_fetch| T[Web tools]
```

The backend is split into `system`, `rag`, `security` and `common` packages. The app lives in `cognia-ui` (Vue 3, Vite, Tailwind CSS, shadcn-vue). The public marketing site lives in `cognia-web` (Next.js, static export).
The Flutter companion lives in `cognia-mobile`; MCP OAuth and mobile relay endpoints are part of the Spring Boot backend.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="./docs/screenshots/channel-file-manager.png" alt="Channel file manager with folders and document list" /></td>
    <td width="50%"><img src="./docs/screenshots/channel-processing-retry.png" alt="Document processing records and retry controls" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Channel file manager</sub></td>
    <td align="center"><sub>Ingestion records and retry</sub></td>
  </tr>
</table>

## Documentation

| Document | Contents |
| --- | --- |
| [`cognia-mobile`](cognia-mobile/README.md) | Flutter companion for Android and iOS, QR pairing and task control (Chinese) |
| [`docs/beta-release.md`](docs/beta-release.md) | Manual multi-platform builds and GitHub pre-release (Chinese) |
| [`docs/MCP.md`](docs/MCP.md) | Connect an OAuth client to the MCP server for channels, subscriptions and file uploads (Chinese) |
| [`docs/API.md`](docs/API.md) | REST API reference and payload examples (Chinese) |
| [`docs/BOTS.md`](docs/BOTS.md) | Feishu, DingTalk and QQ group bot setup, callbacks and security modes (Chinese) |
| [`cognia-web/README.md`](cognia-web/README.md) | Marketing site development, SEO and deployment |
| [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) | Third-party components and licenses |
| [`LICENSE`](LICENSE) | MIT license |

## Configuration

Cognia works out of the box with environment variables only for bootstrap. Object storage, model providers, retrieval parameters, prompts, SMTP, registration policy and scheduled tasks are stored in the database and edited in the console.

| Variable | Purpose |
| --- | --- |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | PostgreSQL database used by Compose |
| `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` | Direct backend datasource override |
| `REDIS_HOST`, `REDIS_PORT` | Redis connection |
| `JWT_SECRET` | JWT signing key; at least 32 bytes |
| `SETTINGS_SECRET` | Master key for encrypted database secrets; changing it makes existing secrets unreadable |
| `APP_ENV` | `development` (default) or `production`; production hides local callback hints |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_EMAIL` | Initial administrator |
| `CORS_ALLOWED_ORIGINS` | Browser origins allowed to call the API directly |
| `OLLAMA_BASE_URL` | Optional local or external Ollama endpoint |
| `INIT_DATA_ENABLED` | Seed roles, permissions, admin and default data |
| `APP_TIME_ZONE` | Default display time zone |

See [`.env.example`](.env.example) for the complete Compose configuration. Never commit real credentials.

## Repository layout

```text
src/main/java/bao/gabriel/cognia/
  system/     users, teams, channels, settings, notifications, audit, storage, mail, tasks
  rag/        models, retrieval, chat, tools, cache, feedback, ingestion queue
  security/   JWT, sessions, permissions, Turnstile
  common/     API envelope, exceptions, crypto, document parsing, OCR, chunking
src/main/resources/db/releases    Flyway database migrations
cognia-ui/                         Vue 3 app and desktop packaging
cognia-web/                        Next.js marketing site (static export)
cognia-mobile/                     Flutter app for Android and iOS
docs/                              API reference and screenshots
docker-compose.yml                 local / single-host deployment
```

## Build and test

```bash
./mvnw -DskipTests compile                      # backend compile
./mvnw test                                     # backend tests
cd cognia-ui && pnpm build                      # type-check + frontend build
cd cognia-web && npm install && npm run build   # marketing site -> out/
cd cognia-mobile && flutter analyze && flutter test  # Flutter companion
```

Desktop packaging:

```bash
cd cognia-ui
pnpm dist:desktop
```

The manual `Cognia Beta 0.1.0` workflow also builds Android APKs, an unsigned iOS IPA and the backend JAR, then publishes a GitHub pre-release with `SHA256SUMS.txt`. See [docs/beta-release.md](docs/beta-release.md).

License and third-party notices are bundled with the desktop build.

## Security

- Replace every default secret before exposing Cognia to the internet.
- Keep `.env`, model API keys, object-storage credentials and access tokens out of Git.
- Restrict upload types, file size, recycle-bin retention and team permissions in the console.
- Put HTTPS and authentication in front of public deployments; avoid exposing PostgreSQL, Redis and object-storage ports directly.
- OAuth, OIDC, MCP OAuth and two-factor authentication are opt-in and stay hidden until configured.
- Mobile pairing uses a short-lived QR credential and an encrypted relay; do not publish an unencrypted backend port to the public internet.
- Bot webhooks and MCP endpoints should sit behind a reverse proxy with body-size limits and request-rate controls.

## Contributing

Issues and pull requests are welcome. For larger changes, open an issue first so the design can be discussed before implementation. Please keep pull requests focused, include the relevant build/test results, and never commit credentials or generated data.

## Acknowledgements

Cognia is built on the work of these open-source projects:

- [Spring Boot](https://spring.io/projects/spring-boot) — backend framework
- [Vue.js](https://vuejs.org/) and [shadcn-vue](https://www.shadcn-vue.com/) — application UI
- [Next.js](https://nextjs.org/) and [Tailwind CSS](https://tailwindcss.com/) — marketing site
- [Electron](https://www.electronjs.org/) — desktop shell
- [Flutter](https://flutter.dev/) and [shadcn_flutter](https://pub.dev/packages/shadcn_flutter) — mobile companion
- [PostgreSQL](https://www.postgresql.org/) and [pgvector](https://github.com/pgvector/pgvector) — relational storage and vector search
- S3-compatible object storage for self-hosted deployments
- [Ollama](https://ollama.com/) — local model runtime

See [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) for the complete list.

## License

[MIT](LICENSE) © Cognia contributors
