const rawSiteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://cognia.dooper.top";
const rawAppUrl = process.env.NEXT_PUBLIC_APP_URL || rawSiteUrl;

export const siteConfig = {
  name: "Cognia",
  title: "Cognia — 开源 RAG 知识库与团队知识空间",
  shortTitle: "Cognia · 开源 RAG 知识库",
  description:
    "Cognia 是开源的 RAG 知识库与团队知识空间。支持网页、桌面与手机控制，通过 MCP 接入 AI 客户端；上传文档自动解析、分片与向量化，在频道里检索问答，每个回答都有出处。支持 OpenAI 兼容模型与 Ollama，Docker Compose 自托管，MIT License。",
  url: rawSiteUrl.replace(/\/$/, ""),
  appUrl: rawAppUrl.replace(/\/$/, ""),
  github:
    process.env.NEXT_PUBLIC_GITHUB_URL ||
    "https://github.com/bao-cn/Cognia",
  version: "0.1.0-beta.1",
  keywords: [
    "Cognia",
    "RAG",
    "知识库",
    "开源知识库",
    "团队知识库",
    "AI 知识库",
    "检索增强生成",
    "文档问答",
    "向量数据库",
    "pgvector",
    "Ollama",
    "自托管",
    "Docker",
    "Vue",
    "Spring Boot",
    "MCP",
    "桌面端",
    "手机控制",
    "Flutter",
  ],
};
