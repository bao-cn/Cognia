import { ArrowRight, Check, FileUp, Layers3, MessageSquareQuote } from "lucide-react";
import { SectionHeading } from "@/components/section-heading";

const steps = [
  {
    number: "01",
    icon: FileUp,
    title: "把资料放进频道",
    description:
      "拖拽上传 PDF、Word、PPT、Markdown 或图片。大文件会进入可恢复的处理队列，失败可重试，不会卡住整个工作区。",
    detail: "解析 → OCR → 分片 → 向量化",
  },
  {
    number: "02",
    icon: Layers3,
    title: "在频道内检索",
    description:
      "问题先在频道范围内检索，语义召回与关键词召回互补；命中片段按相关度排序，再交给模型生成。",
    detail: "语义检索 + 关键词检索 + 重排",
  },
  {
    number: "03",
    icon: MessageSquareQuote,
    title: "带着出处回答",
    description:
      "模型只基于检索到的片段作答，回答下方保留引用编号。点开就能看到原文片段，继续追问也不会丢上下文。",
    detail: "回答 · 引用 · 追问 · 追溯",
  },
];

export function Workflow() {
  return (
    <section id="workflow" className="relative scroll-mt-24 overflow-hidden border-y border-white/[0.06] bg-white/[0.015] py-20 sm:py-28">
      <div className="pointer-events-none absolute left-1/2 top-0 h-px w-2/3 -translate-x-1/2 bg-gradient-to-r from-transparent via-[#a8c0ff]/30 to-transparent" />
      <div className="container-page">
        <div className="reveal">
          <SectionHeading
            eyebrow="从资料到回答"
            title="三步，建立可追溯的知识闭环"
            description="知识库不是把文件传上去就结束了。Cognia 把处理、检索和回答串成一条可观察的链路。"
          />
        </div>

        <div className="mt-12 grid gap-4 lg:grid-cols-3">
          {steps.map((step, index) => (
            <div key={step.number} className="reveal-item group relative flex flex-col rounded-2xl border border-white/[0.07] bg-[#0b0c10] p-6 transition duration-300 hover:-translate-y-1 hover:border-[#a8c0ff]/20 hover:bg-[#0d0f15] hover:shadow-[0_24px_80px_-50px_rgba(140,165,235,0.6)]">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] tracking-[0.18em] text-white/25">{step.number}</span>
                <span className="flex size-8 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.025] text-[#a8c0ff]/70 transition duration-300 group-hover:border-[#a8c0ff]/25 group-hover:text-[#cfe0ff]">
                  <step.icon className="size-4" strokeWidth={1.6} />
                </span>
              </div>
              <h3 className="mt-7 text-[17px] font-medium text-white/90">{step.title}</h3>
              <p className="mt-3 text-[13px] leading-6 text-white/50">{step.description}</p>
              <div className="mt-6 flex items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[9px] text-white/40 transition group-hover:border-white/[0.1] group-hover:text-white/55">
                <Check className="size-3 text-emerald-300/70" />
                {step.detail}
              </div>
              {index < steps.length - 1 ? (
                <ArrowRight className="connector-pulse absolute -right-3 top-1/2 z-10 hidden size-4 text-[#a8c0ff]/70 lg:block" />
              ) : null}
            </div>
          ))}
        </div>

        <div className="reveal mt-6 grid gap-4 rounded-2xl border border-white/[0.07] bg-[#0b0c10] p-6 sm:grid-cols-3">
          {[
            ["可恢复处理", "处理任务租约、心跳、重试与死信，长文档也能稳定入库。"],
            ["可观察检索", "模型、token、延迟、命中片段和引用来源都能在后台查看。"],
            ["可替换模型", "对话、嵌入、重排分别配置，本地模型也能接入。"],
          ].map(([title, description]) => (
            <div key={title} className="flex gap-3">
              <span className="mt-1 size-1.5 shrink-0 rounded-full bg-[#a8c0ff]/70" />
              <div>
                <div className="text-[12px] font-medium text-white/75">{title}</div>
                <p className="mt-1 text-[11.5px] leading-5 text-white/45">{description}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
