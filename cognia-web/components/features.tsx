import {
  Check,
  Cpu,
  FileText,
  GitBranch,
  Layers,
  Quote,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { SectionHeading } from "@/components/section-heading";
import { SpotlightCard } from "@/components/spotlight-card";

const features = [
  {
    icon: Layers,
    title: "频道，就是知识边界",
    description:
      "个人频道或团队频道，公开或私有。文档、权限、问答都围绕频道组织，不再把资料散落在网盘和聊天记录里。",
    span: "lg:col-span-2",
    visual: <ChannelVisual />,
  },
  {
    icon: Sparkles,
    title: "从文档到答案",
    description: "上传即解析，自动 OCR、分片、向量化。检索命中片段后才生成回答。",
    visual: <PipelineVisual />,
  },
  {
    icon: Quote,
    title: "每个回答都有出处",
    description: "回答下方列出来源文件、片段和相似度，点开即可核对原文，而不是相信一段没有依据的话。",
    visual: <CitationVisual />,
  },
  {
    icon: Cpu,
    title: "模型自由替换",
    description: "OpenAI 兼容接口、DeepSeek、GLM，或通过 Ollama 跑本地模型。嵌入模型与对话模型可以分开配置。",
    visual: <ModelVisual />,
  },
  {
    icon: Users,
    title: "为小团队而设计",
    description: "没有复杂的组织树。邀请成员、创建频道、订阅公开频道，知识自然流动。",
    visual: <TeamVisual />,
  },
  {
    icon: ShieldCheck,
    title: "数据留在自己手里",
    description: "Docker Compose 自托管，PostgreSQL + pgvector、MinIO、Redis 全部可控；MIT License。",
    span: "lg:col-span-2",
    visual: <DeployVisual />,
  },
  {
    icon: GitBranch,
    title: "开源，而不是黑盒",
    description: "代码公开，部署方式透明。可以审计、二次开发，也可以只把其中一部分接进自己的工作流。",
    visual: <LicenseVisual />,
  },
];

export function Features() {
  return (
    <section id="features" className="relative scroll-mt-24 py-20 sm:py-28">
      <div className="pointer-events-none absolute inset-x-0 top-40 mx-auto h-72 max-w-4xl rounded-full bg-[radial-gradient(closest-side,rgba(150,130,235,0.08),transparent)] blur-2xl" />
      <div className="container-page relative">
        <div className="reveal flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
          <SectionHeading
            eyebrow="为什么是 Cognia"
            title={
              <>
                不是另一个聊天框，
                <br />
                而是一套知识的基础设施
              </>
            }
            description="把文档、检索、问答、权限和团队协作放进同一个系统。既能给一个课题组用，也能部署成组织内部的知识入口。"
          />
          <div className="flex flex-wrap gap-2 text-[11px] text-white/45">
            {["文档解析", "混合检索", "引用溯源", "团队协作", "自托管"].map((tag) => (
              <span key={tag} className="rounded-full border border-white/10 px-3 py-1.5">
                {tag}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {features.map((feature, index) => {
            const accent = ["#a8c0ff", "#c4b5fd", "#7dd3fc", "#6ee7b7", "#f0abfc", "#fcd34d", "#a8c0ff"][index];
            return (
            <SpotlightCard
              key={feature.title}
              className={`reveal-item p-5 sm:p-6 ${feature.span ?? ""}`}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="flex size-8 items-center justify-center rounded-lg border transition duration-300 group-hover:-rotate-6 group-hover:scale-105"
                  style={{ color: accent, backgroundColor: `${accent}12`, borderColor: `${accent}30` }}
                >
                  <feature.icon className="size-4" strokeWidth={1.7} />
                </span>
                <h3 className="text-[15px] font-medium text-white/90">{feature.title}</h3>
              </div>
              <p className="mt-3 max-w-xl text-[13px] leading-6 text-white/50">{feature.description}</p>
              <div className="mt-5 transition duration-500 group-hover:translate-y-[-2px]">{feature.visual}</div>
            </SpotlightCard>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function ChannelVisual() {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {[
        { name: "产品文档", meta: "128 个文档", public: true },
        { name: "红楼梦", meta: "123 个文档", public: true },
        { name: "发布计划", meta: "仅团队成员", public: false },
      ].map((channel) => (
        <div key={channel.name} className="rounded-xl border border-white/[0.07] bg-black/20 p-3">
          <div className="flex items-center gap-2 text-[11px] text-white/75">
            <Layers className="size-3.5 text-white/30" />
            {channel.name}
            <span
              className={`ml-auto rounded-full px-1.5 py-0.5 text-[8px] ${
                channel.public ? "bg-emerald-400/10 text-emerald-300/80" : "bg-white/[0.06] text-white/30"
              }`}
            >
              {channel.public ? "公开" : "私有"}
            </span>
          </div>
          <div className="mt-2 text-[9px] text-white/30">{channel.meta}</div>
        </div>
      ))}
    </div>
  );
}

function PipelineVisual() {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[9px]">
      {["PDF", "DOCX", "PPTX", "MD"].map((type) => (
        <span key={type} className="rounded-md border border-white/10 px-1.5 py-1 text-white/40">
          {type}
        </span>
      ))}
      <span className="text-white/20">→</span>
      <span className="rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-1 text-white/55">解析 / OCR</span>
      <span className="text-white/20">→</span>
      <span className="rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-1 text-white/55">分片 · 向量</span>
      <span className="text-white/20">→</span>
      <Search className="size-3.5 text-emerald-300/70" />
    </div>
  );
}

function CitationVisual() {
  return (
    <div className="space-y-1.5">
      {[
        ["01", "产品概念与术语.md", "92%"],
        ["02", "频道与团队设计说明.md", "87%"],
      ].map(([index, name, score]) => (
        <div key={index} className="flex items-center gap-2 rounded-lg border border-white/[0.07] px-2.5 py-2 text-[9px]">
          <span className="text-white/25">{index}</span>
          <FileText className="size-3 text-white/30" />
          <span className="truncate text-white/55">{name}</span>
          <span className="ml-auto text-emerald-300/70">{score}</span>
        </div>
      ))}
    </div>
  );
}

function ModelVisual() {
  return (
    <div className="flex flex-wrap gap-1.5 text-[9px] text-white/40">
      {["OpenAI Compatible", "DeepSeek", "GLM", "Ollama", "Local Embedding"].map((model) => (
        <span key={model} className="rounded-full border border-white/10 px-2 py-1">
          {model}
        </span>
      ))}
    </div>
  );
}

function TeamVisual() {
  return (
    <div className="flex items-center gap-2">
      {["管", "研", "设", "运"].map((member, index) => (
        <div
          key={member}
          className="flex size-7 items-center justify-center rounded-full border border-[#0b0c0f] text-[9px] font-medium text-black"
          style={{
            background: ["#f5c26b", "#a8c0ff", "#8fd3b6", "#d8b4fe"][index],
            marginLeft: index === 0 ? 0 : "-6px",
          }}
        >
          {member}
        </div>
      ))}
      <span className="ml-1 text-[9px] text-white/30">+8 位成员</span>
    </div>
  );
}

function LicenseVisual() {
  return (
    <div className="space-y-1.5 text-[9px]">
      {[
        ["MIT License", "允许商用、修改与分发"],
        ["Self-hosted", "数据与索引都在自己的环境"],
        ["Open source", "GitHub 上持续迭代"],
      ].map(([title, detail]) => (
        <div key={title} className="flex items-center gap-2 rounded-lg border border-white/[0.07] px-2.5 py-2">
          <Check className="size-2.5 text-emerald-300/70" />
          <span className="text-white/55">{title}</span>
          <span className="ml-auto text-right text-white/25">{detail}</span>
        </div>
      ))}
    </div>
  );
}

function DeployVisual() {
  return (
    <div className="flex flex-wrap gap-2 text-[9px]">
      {["PostgreSQL + pgvector", "Redis", "MinIO / S3", "Docker Compose", "MIT License"].map((item) => (
        <span key={item} className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.07] px-2 py-1.5 text-white/45">
          <Check className="size-2.5 text-emerald-300/70" />
          {item}
        </span>
      ))}
    </div>
  );
}
