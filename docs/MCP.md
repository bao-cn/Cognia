# 用 OAuth 连接 Cognia MCP Server

在 Cognia「设置 → MCP 客户端授权」复制服务器地址。客户端选择 **Streamable HTTP** 和 **OAuth**，粘贴完整地址，再在浏览器中登录 Cognia。核对客户端回调地址，勾选允许的操作。默认只勾选请求中的读取权限，写入权限需手动开启。可在同一设置页查看到期时间和撤销授权。

客户端需支持授权码、PKCE S256 和资源指示符。可以动态注册，也可以使用管理员预先创建的客户端 ID。无需提供 Cognia 密码、站点 JWT 或模型密钥。已有的第三方登录和桌面插件授权配置与此服务相互独立。

## 管理 OAuth 应用

在「管理控制台 → 系统配置 → OAuth 应用管理」按名称或客户端 ID 搜索应用。查看需要 `settings:read`，创建、修改、删除和撤销还需 `settings:update`。管理接口位于 `/api/v1/admin/oauth/clients`，只接受站点登录凭据。

点击「MCP 接入指南」可复制本站的 MCP Server 地址、OAuth 授权地址、令牌地址、权限名及两类客户端的配置示例。也可以在应用所在行点击「接入配置」，自动填入 Client ID、首个回调地址和应用允许的权限。示例为通用字段对照，请按所用客户端的配置格式填写。机密客户端的示例只包含密钥占位符。

1. 选择「创建客户端」，选择客户端类型并填写名称和回调地址。每行一个地址，最多 8 个，必须与授权请求中的地址完全一致。类型创建后不能修改。
2. 勾选应用允许申请的权限，默认仅选 `channels:read`。创建后复制客户端 ID，填入支持预注册的 MCP 客户端。部分客户端会自动请求服务端公布的全部权限。授权页只列出请求范围与应用允许范围的交集，用户可进一步缩减范围。请求包含未知权限或交集为空时返回 `invalid_scope`。
3. 在「编辑」中修改配置或停用客户端。增加范围不会扩大已有授权。移除回调地址或权限会撤销使用这些配置的整条授权，其他授权保持有效。修改配置后，尚未完成的授权需要重新发起。
4. 打开「用户授权」按用户名查看有效记录、实际授权范围、回调地址及授权和到期时间。可撤销单条授权，也可撤销应用全部授权。全部撤销会覆盖筛选结果以外的用户，并使尚未兑换的授权码失效。
5. 停用或删除会撤销该 ID 的所有授权。重新启用后需重新授权。删除后该 ID 永久失效。

管理员创建的注册长期保留。动态注册按下文所述期限自动到期。应用名称可以重复，请以客户端 ID 和回调地址区分。停用某个 ID 不会禁止其他客户端发起新的动态注册，新注册仍需用户明确授权。

### 客户端类型与密钥

| 类型 | 适用场景 | 创建时生成 | 换码、刷新和撤销令牌时的客户端认证 |
| --- | --- | --- | --- |
| 公开客户端（默认） | 浏览器、桌面和移动应用 | Client ID | 只提交 `client_id`，认证方式为 `none` |
| 机密客户端 | 能安全保存密钥的服务端应用 | Client ID 和 Client Secret | 使用 `client_secret_basic` 或 `client_secret_post` |

已有客户端和动态注册的客户端均为公开客户端。两种类型都需要用户同意和 PKCE S256，不支持 `client_credentials`。机密客户端仅可由管理员创建。管理 API 创建时传入 `"clientType": "CONFIDENTIAL"`，省略该字段或传入 `"PUBLIC"` 创建公开客户端。

机密客户端创建或重置成功时，响应中的 `data.clientId` 和 `data.clientSecret` 对应控制台弹窗内的两项凭据。请立即复制密钥并保存到服务端密钥管理工具中。系统只存储密钥摘要，关闭弹窗后无法找回。不要把密钥写入前端代码、URL、日志或发给 `/mcp`。

在应用列表点「重置密钥」，或向 `/api/v1/admin/oauth/clients/{clientId}/reset-secret` 发送 POST 请求。请求体示例为 `{"revision":1,"revokeGrants":false}`，请使用列表返回的最新版本号。重置后 Client ID 不变，旧密钥、进行中的授权请求和未兑换的授权码立即失效。请及时更新服务端配置。默认保留已有授权和访问令牌，刷新时需使用新密钥。若怀疑泄露，请勾选「同时撤销该客户端的全部用户授权」或设置 `revokeGrants` 为 `true`，所有用户均需重新授权。

## 部署

| 环境 | 客户端填写的地址 | 授权页面所在站点 |
| --- | --- | --- |
| 本地 Maven + Vite | `http://localhost:8080/mcp` | `http://localhost:5173` |
| 默认 Docker Compose | `http://localhost:8088/mcp` | `http://localhost:8088` |
| 生产环境示例 | `https://app.example.com/mcp` | `https://app.example.com` |

生产环境将 `PUBLIC_BASE_URL` 设为对外 API 的 HTTPS 源，例如 `https://app.example.com`，不带路径。前后端域名不同时，另设 `MCP_UI_ORIGIN` 为 Web 应用的 HTTPS 源，并将 Web 源加入 `CORS_ALLOWED_ORIGINS`。客户端使用的服务器地址必须与发现文档返回的 `resource` 完全一致，包括主机名、协议和端口。

仓库内的 Nginx 已代理相关路径。使用其他网关时，请将 `/mcp`、`/.well-known/oauth-*` 和 `/api/` 转到后端，保留 Authorization、WWW-Authenticate 和 MCP-Protocol-Version 头。`/oauth/consent` 由前端路由处理，应禁止被其他网页嵌入。网关应限制动态注册和令牌端点的请求频率与大小，避免记录令牌、授权码或文件正文。

可用以下命令检查部署。第一个请求应返回 401 和含有资源元数据地址的 WWW-Authenticate，第二个应返回 JSON。

```sh
curl -i https://app.example.com/mcp
curl https://app.example.com/.well-known/oauth-protected-resource/mcp
```

## 工具和权限

实际可用范围取决于用户勾选的 OAuth 权限、账号当前角色和频道权限。工具参数中的 ID 使用十进制字符串。用户失去团队或频道权限后，已有授权不能继续访问受限内容。

| OAuth 范围 | 工具 | 用途 |
| --- | --- | --- |
| `channels:read` | `list_subscriptions`, `list_teams`, `list_channels` | 查看可见订阅、团队及个人频道。指定 teamId 列出团队可见频道 |
| `channels:read` | `get_channel`, `list_documents`, `read_document` | 查看目录与文件信息，按 channelId 和 documentId 读取最多 1 MiB 的 Markdown 或 TXT |
| `subscriptions:write` | `subscribe_channel`, `unsubscribe_channel` | 订阅或取消订阅频道 |
| `channels:write` | `create_channel`, `update_channel` | 创建个人或团队私密频道，替换名称与简介 |
| `documents:upload` | `create_folder`, `upload_file` | 新建目录和上传文件，沿用站点存储与频道写入规则 |

上传使用标准 Base64，解码后最多 5 MiB。文件名不能包含路径，禁止覆盖 README 和 AGENT 文件。普通文档会进入站点现有的异步入库流程。服务未开放对话、模型列表、模型调用、向量化管理、任意 API 转发、删除或更改频道可见性的工具。

示例请求将一个内容为 Hello 的文本文件上传到指定频道的根目录。将示例 ID 换成实际频道 ID。

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "upload_file",
    "arguments": {
      "channelId": "123",
      "filename": "hello.txt",
      "contentBase64": "SGVsbG8="
    }
  }
}
```

## 协议与令牌

- 发现入口为 `/.well-known/oauth-protected-resource/mcp` 和 `/.well-known/oauth-authorization-server`。支持 2025-11-25、2025-06-18、2025-03-26 版 MCP 的无状态 JSON 请求和响应。已认证的 GET 返回 405，通知返回 202。
- 向 `/api/v1/oauth2/register` 提交 client_name、redirect_uris 和 token_endpoint_auth_method（none）。回调地址精确匹配，仅接受 HTTPS 或本机 HTTP。动态注册可通过 scope 声明可申请的权限，省略时允许申请全部四项。未使用的动态注册保留 1 小时，成功换码后延长至 90 天。
- 浏览器打开 `/api/v1/oauth2/authorize`，携带 response_type=code、client_id、redirect_uri、state、scope、resource、code_challenge 和 code_challenge_method=S256。未指定 scope 时只请求 channels:read。授权请求 10 分钟内有效。客户端应检查回调 state。
- 机密客户端调用下述 `/token` 和 `/revoke` 时，推荐使用 HTTP Basic，以 Client ID 为用户名、Client Secret 为密码，此时可省略表单中的 `client_id`。也可用 `application/x-www-form-urlencoded` 请求体同时提交 `client_id` 和 `client_secret`。每次请求只能使用一种认证方式。
- 以表单 POST 到 `/api/v1/oauth2/token`，携带 grant_type=authorization_code、code、code_verifier、client_id、redirect_uri 和 resource。授权码单次有效，60 秒过期。以返回的 scope 为准。
- 每次调用 `/mcp` 都通过 Authorization 头发送 Bearer 访问令牌。访问令牌最长有效 1 小时。刷新时发送 grant_type=refresh_token、client_id、refresh_token 和 resource。刷新会轮换令牌对，重用旧刷新令牌会撤销整次授权。请串行刷新并保存最新令牌。
- 每次授权最长 30 天。客户端可向 `/api/v1/oauth2/revoke` 表单提交 client_id 和 token 撤销。用户也可在 Cognia 设置中撤销。退出网页登录与撤销应用授权相互独立。
- Redis 保存授权请求和一次性授权码的摘要索引。PostgreSQL 保存客户端配置、授权及令牌摘要，Flyway 自动创建相关表。写入工具的审计记录包含操作者、客户端 ID、操作和结果，不记录参数正文。

## 使用真实客户端复测

[`mcp-oauth-live.mjs`](../cognia-ui/tests/mcp-oauth-live.mjs) 使用项目中的 MCP TypeScript SDK、Chrome 和本机随机端口的 OAuth 回调服务。请使用一次性实例。脚本会为测试账号完成首次登录确认，创建 OAuth 应用、公开和私密频道，并上传文本文件。结束后请销毁测试实例及其独立数据卷。

1. 使用独立的 PostgreSQL、Redis 和 S3 测试桶启动后端。设置 `SERVER_PORT=18080`、`PUBLIC_BASE_URL=http://127.0.0.1:18080`、`MCP_UI_ORIGIN=http://localhost:15173`、`CORS_ALLOWED_ORIGINS=http://localhost:15173`，以及独立的 JWT 和设置加密密钥。初始化仅用密码登录的测试管理员 `e2eadmin`，配置好对象存储。
2. 在 `cognia-ui` 目录执行 `VITE_PROXY_TARGET=http://127.0.0.1:18080 pnpm dev --port 15173 --strictPort`。
3. 在另一个终端进入 `cognia-ui`，确保 Node 能加载 `playwright` 并已安装 Chromium。可用 `NODE_PATH` 指向独立的测试依赖目录，用 `CHROME_BIN` 指定 Chrome 路径。通过环境变量 `MCP_TEST_PASSWORD` 传入测试账号密码，运行 `node tests/mcp-oauth-live.mjs`。

测试覆盖动态注册、预注册只读客户端、机密客户端、浏览器授权、12 个工具、显式刷新和 401 自动刷新。它还验证两种重置策略，以及用户、管理员和应用撤销授权后访问令牌与刷新令牌均失效。文件内容按上传原文读回，测试不依赖模型服务。

本地开发时，如果登录页显示 HTTP 502，请检查前端代理的上游。默认配置下，`http://localhost:8080/api/v1/settings/public` 和 `http://localhost:5173/api/v1/settings/public` 都应返回 200。若 8080 无法连接，先恢复 Spring Boot 进程。若仅 5173 失败，请核对 `VITE_PROXY_TARGET` 并重启 Vite。
