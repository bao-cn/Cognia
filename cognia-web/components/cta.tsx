import { ArrowUpRight, Download } from "lucide-react";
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
            <div className="inline-flex items-center gap-2 font-mono text-[12px] font-medium uppercase leading-none tracking-[0.22em] text-white/45">
              <svg data-v-922443ab="" viewBox="0 0 24 24" className="size-3 -translate-y-px" aria-hidden="true"><path data-v-922443ab="" d="M9 6C10.53 9.82 13.68 12.97 17.5 14.5C13.68 16.03 10.53 19.18 9 23C7.47 19.18 4.32 16.03 0.5 14.5C4.32 12.97 7.47 9.82 9 6Z" fill="#c7d7ff"></path><path data-v-922443ab="" d="M19.5 1C20.22 2.8 21.7 4.28 23.5 5C21.7 5.72 20.22 7.2 19.5 9C18.78 7.2 17.3 5.72 15.5 5C17.3 4.28 18.78 2.8 19.5 1Z" fill="#a6c2ff" opacity=".7"></path></svg>
              <span className="text-white/30">Beta 0.1.0</span>
            </div>
            <h2 className="mx-auto mt-6 max-w-2xl text-balance text-[30px] font-medium leading-[1.2] tracking-[-0.03em] sm:text-[44px]">
              把团队的知识，
              <br />
              <span className="text-gradient">变成可以追问的空间</span>
            </h2>
            <p className="mx-auto mt-4 max-w-lg text-[13px] leading-6 text-white/52">
              Cognia 已进入 Beta 阶段，提供网页、桌面与手机控制。欢迎试用、反馈，或一起把它做得更好。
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
                href={`${siteConfig.github}/releases`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-11 items-center gap-2 rounded-full border border-white/12 px-6 text-[13px] font-medium text-white/65 transition hover:bg-white/[0.05] hover:text-white"
              >
                <Download className="size-3.5" /> 下载 Beta 客户端
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
