import { ArrowRight, ArrowUpRight, Check, Download, Sparkles } from "lucide-react";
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
          <div className="inline-flex items-center gap-2 font-mono text-[12px] font-medium uppercase leading-none tracking-[0.22em] text-white/45">
            <svg data-v-922443ab="" viewBox="0 0 24 24" className="size-3 -translate-y-px" aria-hidden="true"><path data-v-922443ab="" d="M9 6C10.53 9.82 13.68 12.97 17.5 14.5C13.68 16.03 10.53 19.18 9 23C7.47 19.18 4.32 16.03 0.5 14.5C4.32 12.97 7.47 9.82 9 6Z" fill="#c7d7ff"></path><path data-v-922443ab="" d="M19.5 1C20.22 2.8 21.7 4.28 23.5 5C21.7 5.72 20.22 7.2 19.5 9C18.78 7.2 17.3 5.72 15.5 5C17.3 4.28 18.78 2.8 19.5 1Z" fill="#a6c2ff" opacity=".7"></path></svg>
            <span className="text-white/30">Beta 0.1.0</span>
          </div>

          <h1 className="mt-7 text-balance text-[40px] font-medium leading-[1.12] tracking-[-0.045em] text-white sm:text-[64px] lg:text-[76px]">
            <span className="block overflow-hidden pb-[0.1em]">
              <span className="hero-line block">Cognia</span>
            </span>
            <span className="block overflow-hidden pb-[0.1em] mt-[0.1em]">
              <span className="hero-line text-gradient block" style={{ animationDelay: "110ms" }}>
                知识，以团队的方式生长
              </span>
            </span>
          </h1>

          <p className="animate-rise-late mt-6 max-w-[620px] text-balance text-[14px] leading-7 text-white/55 sm:text-[16px] sm:leading-8">
            为年轻团队、高校组织与新兴企业而生的 RAG 知识系统<br></br>网页、桌面与手机随时接入，通过 MCP 把你的 AI 客户端连到团队知识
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
              href="https://app.dooper.top/"
              target="_blank"
              rel="noreferrer"
              className="btn-shine group relative inline-flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-full bg-white px-6 text-[13px] font-medium text-black shadow-[0_0_36px_-8px_rgba(168,192,255,0.7)] transition hover:bg-white/90 sm:w-auto"
            >
              访问 Demo (demo/demo@123)
              <ArrowUpRight className="size-3.5 opacity-40 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-70" />
            </a>
            <a
              href="#clients"
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.025] px-6 text-[13px] font-medium text-white/65 transition hover:bg-white/[0.06] hover:text-white sm:w-auto"
            >
              <Download className="size-3.5 opacity-60" /> 下载客户端 <ArrowRight className="size-3.5 opacity-50" />
            </a>
          </div>
          <a href="#features" className="animate-rise-late mt-4 inline-flex items-center gap-1.5 text-[11px] text-white/35 transition hover:text-white/65">
            了解它能做什么 <ArrowRight className="size-3 opacity-60" />
          </a>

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
