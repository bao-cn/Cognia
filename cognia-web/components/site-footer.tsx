import Image from "next/image";
import Link from "next/link";
import { GithubIcon } from "@/components/icons";
import { siteConfig } from "@/lib/site";

export function SiteFooter() {
  return (
    <footer className="border-t border-white/[0.06] py-12">
      <div className="container-page flex flex-col gap-8 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link href="/" className="flex items-center gap-2.5">
            <Image src="/logo.png" alt="Cognia" width={28} height={28} className="size-7 rounded-md" />
            <span className="text-[15px] font-semibold">Cognia</span>
          </Link>
          <p className="mt-3 max-w-sm text-[12px] leading-6 text-white/35">
            开源 RAG 知识库与团队知识空间。数据留在自己的服务器上，回答有出处。
          </p>
        </div>
        <div className="grid grid-cols-2 gap-x-16 gap-y-6 text-[12px] text-white/40">
          <div className="space-y-2.5">
            <p className="text-[10px] uppercase tracking-[0.18em] text-white/25">产品</p>
            <a href="#features" className="block hover:text-white">功能</a>
            <a href="#workflow" className="block hover:text-white">工作流</a>
            <a href="#clients" className="block hover:text-white">客户端</a>
            <a href="#self-host" className="block hover:text-white">自托管</a>
          </div>
          <div className="space-y-2.5">
            <p className="text-[10px] uppercase tracking-[0.18em] text-white/25">资源</p>
            <a href={siteConfig.github} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 hover:text-white">
              <GithubIcon className="size-3" /> GitHub
            </a>
            <a href={`${siteConfig.github}#readme`} target="_blank" rel="noreferrer" className="block hover:text-white">文档</a>
            <a href={`${siteConfig.github}/releases`} target="_blank" rel="noreferrer" className="block hover:text-white">Releases</a>
          </div>
        </div>
      </div>
      <div className="container-page mt-10 flex flex-col gap-2 border-t border-white/[0.05] pt-6 text-[11px] text-white/35 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>© {new Date().getFullYear()} Cognia contributors · MIT License</span>
          <a
            href="https://beian.miit.gov.cn/"
            target="_blank"
            rel="noreferrer"
            className="transition hover:text-white/55"
          >
            陇ICP备2022000263号-1
          </a>
          <a
            href="https://beian.mps.gov.cn/#/query/webSearch?code=62011102000239"
            target="_blank"
            rel="noreferrer"
            className="transition hover:text-white/55"
          >
            甘公网安备62011102000239号
          </a>
        </div>
        <span>Beta 0.1.0-beta.1 · 功能与数据结构仍在快速迭代</span>
      </div>
    </footer>
  );
}
