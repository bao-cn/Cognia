import Image from "next/image";
import Link from "next/link";
import { GithubIcon } from "@/components/icons";
import { siteConfig } from "@/lib/site";

const nav = [
  { label: "功能", href: "#features" },
  { label: "工作流", href: "#workflow" },
  { label: "客户端", href: "#clients" },
  { label: "自托管", href: "#self-host" },
  { label: "常见问题", href: "#faq" },
];

export function SiteHeader() {
  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-white/[0.06] bg-[#08090b]/72 backdrop-blur-xl">
      <div className="container-page flex h-16 items-center gap-6">
        <Link href="/" className="group flex items-center gap-2.5" aria-label="Cognia 首页">
          <Image
            src="/logo.png"
            alt="Cognia"
            width={32}
            height={32}
            priority
            className="size-8 rounded-lg object-cover ring-1 ring-white/10 transition duration-500 group-hover:rotate-[-6deg] group-hover:scale-105"
          />
          <span className="text-[17px] font-semibold tracking-tight">Cognia</span>
          <span className="hidden rounded-full border border-white/10 px-2 py-0.5 text-[9px] uppercase tracking-[0.16em] text-white/40 sm:inline">
            Beta
          </span>
        </Link>

        <nav className="ml-4 hidden items-center gap-7 text-[13px] text-white/50 md:flex" aria-label="主导航">
          {nav.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="relative py-1 transition-colors after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:origin-left after:scale-x-0 after:bg-gradient-to-r after:from-[#a8c0ff]/70 after:to-transparent after:transition-transform hover:text-white hover:after:scale-x-100"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2.5">
          <a
            href={siteConfig.github}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-3.5 text-[12px] font-medium text-white/75 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
          >
            <GithubIcon className="size-3.5" />
            <span>GitHub</span>
            <span className="text-white/25">↗</span>
          </a>
        </div>
      </div>
    </header>
  );
}
