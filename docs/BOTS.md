# 群机器人接入

Cognia 支持把频道知识接入飞书、钉钉和 QQ 群。Cognia 只使用 **Webhook 回调模式**，不建立 WebSocket 长连接，因此机器人可以部署在服务器上，由平台主动回调。机器人只会在创建时绑定的频道集合内检索；没有绑定频道时不会退化成全库检索。

## 工作方式

1. 用户在「机器人」页面新建实例，选择平台并填写凭证。
2. 选择机器人固定的检索频道（自己的频道或已订阅的公开频道）。
3. 平台把群内 @ 消息推送到 Cognia 回调地址。
4. Cognia 校验平台签名，按机器人配置做频道过滤，调用内部 RAG，再把答案发回群聊。

每个机器人有独立的回调地址：

```text
{回调基地址}/api/v1/bots/callback/{platform}/{callbackToken}
```

`platform` 为 `feishu`、`dingtalk` 或 `qq`。`callbackToken` 在打开新建机器人弹窗时生成，**不需要先保存机器人**，创建过程中就可以复制到平台后台。保存后地址立即生效。

回调基地址按运行环境自动选择：

- 开发环境：使用内网穿透地址；没有配置时回退到 `http://localhost:8080`
- 生产环境：使用 `PUBLIC_BASE_URL` 指向的正常 API 域名

开发环境需要把隧道地址写入 `BOT_CALLBACK_BASE_URL`：

```bash
APP_ENV=development
BOT_CALLBACK_BASE_URL=https://xxxx.trycloudflare.com
```

生产环境不要使用隧道地址，直接配置公开 API：

```bash
APP_ENV=production
PUBLIC_BASE_URL=https://api.example.com
```

`BOT_CALLBACK_BASE_URL` 是显式覆盖项，优先级最高，主要用于开发隧道。生产环境如果它为空，则使用 `PUBLIC_BASE_URL`。重启后端后，新建机器人弹窗会使用新的地址。

## 本地开发与测试

Webhook 需要平台能访问到你的实例，本机没有公网地址时可以用内网穿透：

```bash
cloudflared tunnel --url http://localhost:8080
# 把输出的 https://xxxx.trycloudflare.com 写入环境变量
APP_ENV=development
BOT_CALLBACK_BASE_URL=https://xxxx.trycloudflare.com
```

如果 `trycloudflare.com` 返回 `429`，可以临时改用 tunnelmole：

```bash
npx tunnelmole 8080
# 使用输出的 https 地址作为 BOT_CALLBACK_BASE_URL
APP_ENV=development
BOT_CALLBACK_BASE_URL=https://xxxx.tunnelmole.net
```

重启后端，复制新建机器人弹窗里的新回调地址到平台后台即可。

公网地址必须是平台能访问到的 HTTPS 地址。没有公网地址时无法完成平台回调配置，这是 Webhook 模式的限制；请先准备内网穿透或反向代理，再进行平台侧保存。

## 权限与安全模式

- **简易模式（默认）**：任何群成员都可以 @ 机器人提问。检索范围仍然是机器人绑定的频道，但不会校验提问人的 Cognia 身份。
- **安全模式**：需要先在机器人编辑页把平台的群成员 ID 绑定到 Cognia 用户名。提问时额外校验：
  - 该平台成员存在有效绑定；
  - 绑定的 Cognia 账号处于启用状态；
  - 该账号对机器人绑定的每个频道仍有读取权限。

安全模式不会扩大检索范围：即使群成员是管理员，也只能检索机器人绑定的频道。

## 系统提示词

每个机器人实例可以在编辑弹窗中单独填写“系统提示词”，只影响该实例。留空时使用后台
「Prompt 配置 → 群机器人默认提示词」中的全局默认值；实例提示词优先级更高。

提示词只约束回答风格与边界，不会改变绑定频道范围。无论提示词如何要求，检索仍会被硬限制在
机器人绑定的频道集合内。

## 外部链接与图片

机器人答案中的引用文件会附加一个限时外链，图片类文档还会以 Markdown 图片形式附在答案末尾。
群聊客户端抓取链接时不会携带 Cognia 登录态，因此这些链接使用签名令牌，而不是用户会话。

在「控制台 → 系统配置 → 对象存储」的「外部文件链接有效期」中配置有效期，默认 86400 秒
（1 天），范围 60 秒到 7 天。链接必须使用公开可访问的 `PUBLIC_BASE_URL` 生成：

```bash
PUBLIC_BASE_URL=https://app.example.com
```

生成的文件地址形如：

```text
https://app.example.com/api/v1/public/files?token=...
```

令牌只暴露文件的上传 key、展示文件名、Content-Type 和过期时间，不包含频道 ID、用户 ID 或
对象存储凭证。链接过期后返回 410，签名错误返回 404。S3/MinIO 端点本身不需要对公网开放，
公网只需要能访问 Cognia 的 `/api/v1/public/files`。

## 飞书

1. 在[飞书开放平台](https://open.feishu.cn/app)创建「企业自建应用」。
2. 在「添加应用能力」中启用机器人。
3. 在「权限管理」申请：
   - `im:message`
   - `im:message.group_at_msg:readonly`
   - `im:message:send_as_bot`
4. 在「事件与回调」中：
   - 订阅 `im.message.receive_v1`（接收消息 v2.0）；
   - 请求地址填写机器人的飞书回调地址；
   - 复制 `Verification Token`。如果开启加密推送，再复制 `Encrypt Key`。
5. 在 Cognia 填写 App ID、App Secret、Verification Token（可选 Encrypt Key）。
6. 发布应用版本，并把机器人添加到群聊。

飞书回调会校验 Verification Token；开启加密时使用 AES-256-CBC 解密事件。

## 钉钉

> 钉钉接入目前处于维护状态：已有机器人继续可用，但控制台暂停新建钉钉机器人。

1. 在 [钉钉开放平台](https://open-dev.dingtalk.com/) 创建「企业内部应用」。
2. 在「凭证与基础信息」复制 Client ID（AppKey）和 Client Secret（AppSecret）。
3. 添加应用能力「机器人」，消息接收模式选择「HTTP 回调」，把 Cognia 回调地址填入消息接收地址。
4. 在「权限管理」申请企业内机器人发送消息权限 `qyapi_robot_sendmsg`。
5. 发布应用并设置可见范围，把机器人添加到群聊。
6. 在 Cognia 填写 Client ID 和 Client Secret；RobotCode 默认使用 Client ID，仅当机器人页面显示的编码不同时填写。
7. 如果「事件订阅」开启了消息体加密，再复制该页面的 Token 和 EncodingAESKey，填入 Cognia 的「回调 Token」和「EncodingAESKey」。

钉钉企业内部应用回调有两种模式：

- 明文：使用 `timestamp` / `nonce` / `signature` 查询参数，按钉钉事件订阅的 SHA-1 签名校验。
- 加密：请求体为 `{"encrypt":"..."}`，Cognia 使用 `EncodingAESKey` 做 AES-CBC 解密，并校验 `msg_signature`。加密模式下 Token 和 EncodingAESKey 都必须填写。

两种模式都拒绝与当前时间相差超过 1 小时的请求。机器人回复使用回调中的 `sessionWebhook`，不会长期保存群会话地址。

钉钉加密模式的回调响应不是明文 `{"success":true}`，而是包含 `msg_signature`、`timeStamp`、`nonce`、`encrypt` 的加密 JSON；Cognia 已按钉钉规范返回加密后的 `success`。

> 回调地址只有在机器人保存后才会生效。新建弹窗里的地址是草稿地址，平台后台填好后请先点「创建机器人」，否则会返回 404。

## QQ

1. 在 [QQ 开放平台](https://bot.q.qq.com/wiki/) 创建机器人应用。
2. 在「开发设置」中获取 AppID、AppSecret。
3. 在「回调配置」填写 Cognia 生成的回调地址，并选择 Webhook 模式。
4. 订阅群 @ 消息事件 `GROUP_AT_MESSAGE_CREATE`。
5. 在 Cognia 只填写 AppID 和 AppSecret；签名密钥由 AppSecret 推导，不需要额外上传公钥/私钥。
6. 将机器人添加到 QQ 群。

QQ 回调使用 `X-Signature-Ed25519` 和 `X-Signature-Timestamp` 请求头。Cognia 按 QQ 规则用 AppSecret 推导 Ed25519 密钥：普通事件用推导出的公钥验签，`op=13` 的回调地址验证请求本身不携带签名，直接用私钥返回 `plain_token` 的签名。

## 运维建议

- 每个机器人独立限流：同一机器人、同一群成员每分钟最多 10 次提问。
- 单次回答超时 25 秒，超时会向群里返回简短提示。
- 平台凭证使用与 SMTP 密码相同的 AES-GCM 密钥加密后存入 `sys_bot.credentials`，接口不会返回明文。
- 删除机器人会立即删除频道绑定、账号绑定和回调地址。
- 生产环境建议使用 HTTPS 回调、固定出口 IP，并定期轮换平台凭证。
