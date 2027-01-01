export const faqItems = [
  {
    question: "Cognia 是免费开源的吗？",
    answer:
      "是的。Cognia 以 MIT License 开源，代码托管在 GitHub。你可以直接使用、修改和分发，也可以部署在自己的服务器上。",
  },
  {
    question: "Cognia 支持哪些文档格式？",
    answer:
      "目前支持 PDF、Word、PowerPoint、Markdown、Excel、CSV、纯文本和图片等常见格式。文档上传后会经过解析、OCR（按需）、分片和向量化，才能被检索和问答。",
  },
  {
    question: "必须使用 OpenAI 吗？",
    answer:
      "不需要。Cognia 支持任意 OpenAI 兼容接口，也可以接入 DeepSeek、GLM、通义千问等服务；同时支持通过 Ollama 使用本地模型和本地嵌入模型。",
  },
  {
    question: "如何部署 Cognia？",
    answer:
      "推荐使用 Docker Compose，一条命令启动 Web、API、PostgreSQL/pgvector、Redis 和 S3 对象存储。也支持分别部署前端、后端和对象存储，配置项可以全部在管理后台完成。",
  },
  {
    question: "回答会给出引用来源吗？",
    answer:
      "会。Cognia 会先检索相关文档片段，再基于命中的片段生成回答，并在回答下方列出来源文件、片段和相似度，方便核对原文。",
  },
  {
    question: "有桌面端和手机端吗？",
    answer:
      "有。桌面端支持 Windows、macOS 和 Linux，提供本地工作空间、本地 Skills、文件卡片和加密设备会话；手机端支持 Android 与 iOS，通过扫描桌面端二维码进行控制，不需要在手机上配置模型。Beta 安装包从 GitHub Releases 下载，桌面包目前未签名，iOS 包需要自行签名。",
  },
  {
    question: "可以通过 MCP 接入其他 AI 客户端吗？",
    answer:
      "可以。Cognia 提供基于 OAuth 2.1 与 PKCE 的 MCP Server，Claude、Cursor 等支持 MCP 的客户端可以读取频道与文档、管理订阅并上传文件。管理员在控制台维护 OAuth 应用和授权记录，权限同时受 OAuth scope 与账号角色约束。",
  },
  {
    question: "现在可以用于生产环境吗？",
    answer:
      "Cognia 目前处于 Beta 阶段，功能与数据结构仍在快速迭代。建议先用于内部团队、课题组或小范围试用，升级前备份数据库与对象存储，并阅读 Beta 发布说明与桌面端签名说明。",
  },
];
