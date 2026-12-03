import { ArrowRight, ArrowUpRight, Check, Sparkles } from "lucide-react";
import { GithubIcon } from "@/components/icons";
import { ProductPreview } from "@/components/product-preview";
import { TiltPreview } from "@/components/tilt-preview";
import { siteConfig } from "@/lib/site";

export function Hero() {
  return (
    <section className="relative overflow-hidden pb-10 pt-32 sm:pt-40">
      <div className="pointer-events-none absolute inset-0 hero-haze" />
      <div className="pointer-events-none absolute inset-0 grid-fade opacity-60" />
      <div className="noise pointer-events-none absolute inset-0 opacity-[0.035] mix-blend-soft-light" />
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="aurora aurora-a" />
        <div className="aurora aurora-b" />
        <div className="aurora aurora-c" />
        <div className="hero-beam absolute inset-x-0 top-0 h-[820px]" />
        {[
          { left: "18%", top: "22%", delay: "0s" },
          { left: "76%", top: "18%", delay: "2.4s" },
          { left: "64%", top: "38%", delay: "5.1s" },
          { left: "31%", top: "46%", delay: "7.6s" },
          { left: "87%", top: "52%", delay: "3.2s" },
        ].map((spark) => (
          <span
            key={`${spark.left}-${spark.top}`}
            className="spark"
            style={{ left: spark.left, top: spark.top, animationDelay: spark.delay }}
          />
        ))}
      </div>

      <div className="container-page relative">
        <div className="mx-auto flex max-w-[860px] flex-col items-center text-center">
          <div className="animate-rise inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.035] px-3.5 py-1.5 text-[10px] font-medium tracking-[0.14em] text-white/45">
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-300/70" />
              <span className="relative inline-flex size-1.5 rounded-full bg-emerald-300" />
            </span>
            PREVIEW · {siteConfig.version}
            <span className="h-3 w-px bg-white/10" />
            <span className="text-white/30">仍在快速迭代</span>
          </div>

          <h1 className="mt-7 text-balance text-[40px] font-medium leading-[1.12] tracking-[-0.045em] text-white sm:text-[64px] lg:text-[76px]">
            <span className="block overflow-hidden pb-[0.08em]">
              <span className="hero-line block">开源的 RAG 知识库</span>
            </span>
            <span className="block overflow-hidden pb-[0.08em]">
              <span className="hero-line text-gradient block" style={{ animationDelay: "110ms" }}>
                让知识在频道里生长
              </span>
            </span>
          </h1>

          <p className="animate-rise-late mt-6 max-w-[620px] text-balance text-[14px] leading-7 text-white/55 sm:text-[16px] sm:leading-8">
            Cognia 把文档、检索与问答放进同一个频道。上传资料，
            <span className="whitespace-nowrap">自动解析和向量化</span>；用自然语言提问，
            <span className="text-white/65">每个回答都有出处</span>。团队、高校与个人都能自托管。
          </p>

          <div className="animate-rise-late mt-8 flex w-full flex-col items-center justify-center gap-3 sm:flex-row">
            <a
              href={siteConfig.github}
              target="_blank"
              rel="noreferrer"
              className="btn-shine group relative inline-flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-full bg-white px-6 text-[13px] font-medium text-black shadow-[0_0_36px_-8px_rgba(168,192,255,0.7)] transition hover:bg-white/90 sm:w-auto"
            >
              <GithubIcon className="size-4" />
              在 GitHub 上查看
              <ArrowUpRight className="size-3.5 opacity-40 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-70" />
            </a>
            <a
              href="#features"
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.025] px-6 text-[13px] font-medium text-white/65 transition hover:bg-white/[0.06] hover:text-white sm:w-auto"
            >
              了解它能做什么 <ArrowRight className="size-3.5 opacity-50" />
            </a>
          </div>

          <div className="animate-rise-late mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[10px] text-white/35">
            {["MIT License", "Docker Compose 自托管", "OpenAI 兼容 · Ollama", "回答带引用"].map((item) => (
              <span key={item} className="inline-flex items-center gap-1.5">
                <Check className="size-2.5 text-emerald-300/60" /> {item}
              </span>
            ))}
          </div>
        </div>

        <div className="animate-rise-late relative mx-auto mt-14 max-w-[1120px] sm:mt-16">
          <div aria-hidden className="pointer-events-none absolute -inset-x-16 -top-12 bottom-0 bg-[radial-gradient(50%_60%_at_50%_20%,rgba(120,145,210,0.2),transparent_72%)]" />
          <div className="preview-float relative">
            <div aria-hidden className="preview-glow pointer-events-none absolute -inset-5 opacity-55" />
            <div className="relative rounded-[18px] bg-gradient-to-b from-[#a8c0ff]/35 via-white/10 to-white/[0.04] p-px shadow-[0_50px_140px_-40px_rgba(0,0,0,0.95),0_0_120px_-24px_rgba(120,150,230,0.5)]">
              <div className="rounded-[17px] bg-[#08090b] p-1.5">
                <TiltPreview>
                  <ProductPreview />
                </TiltPreview>
              </div>
            </div>
          </div>
          <div aria-hidden className="pointer-events-none absolute inset-x-0 -bottom-1 h-32 bg-gradient-to-t from-[#08090b] to-transparent" />
        </div>
      </div>
    </section>
  );
}
