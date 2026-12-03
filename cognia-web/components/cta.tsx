import { ArrowUpRight } from "lucide-react";
import { GithubIcon } from "@/components/icons";
import { siteConfig } from "@/lib/site";

export function Cta() {
  return (
    <section className="py-20 sm:py-28">
      <div className="container-page">
        <div className="reveal group relative overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0b0d12] px-6 py-14 text-center shadow-[0_40px_140px_-80px_rgba(130,160,240,0.7)] sm:px-12 sm:py-20">
          <div className="pointer-events-none absolute inset-0 hero-haze opacity-90" />
          <div className="pointer-events-none absolute inset-0 grid-fade opacity-45" />
          <div aria-hidden className="aurora -bottom-40 left-1/2 h-72 w-[38rem] -translate-x-1/2 opacity-40" />
          <div aria-hidden className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 cta-sheen" />
          <div className="relative">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[10px] uppercase tracking-[0.16em] text-white/40">
              <span className="size-1.5 rounded-full bg-emerald-400" /> Preview · {siteConfig.version}
            </span>
            <h2 className="mx-auto mt-6 max-w-2xl text-balance text-[30px] font-medium leading-[1.2] tracking-[-0.03em] sm:text-[44px]">
              把团队的知识，
              <br />
              <span className="text-gradient">变成可以追问的空间</span>
            </h2>
            <p className="mx-auto mt-4 max-w-lg text-[13px] leading-6 text-white/52">
              Cognia 仍在预览阶段，但已经可以部署起来解决真实问题。欢迎试用、反馈，或一起把它做得更好。
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <a
                href={siteConfig.github}
                target="_blank"
                rel="noreferrer"
                className="btn-shine relative inline-flex h-11 items-center gap-2 overflow-hidden rounded-full bg-white px-6 text-[13px] font-medium text-black shadow-[0_0_44px_-10px_rgba(168,192,255,0.9)] transition hover:scale-[1.02] hover:bg-white/90"
              >
                <GithubIcon className="size-4" /> 在 GitHub 上查看
                <ArrowUpRight className="size-3.5 opacity-50" />
              </a>
              <a
                href={`${siteConfig.github}#readme`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-11 items-center gap-2 rounded-full border border-white/12 px-6 text-[13px] font-medium text-white/65 transition hover:bg-white/[0.05] hover:text-white"
              >
                阅读部署文档
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
