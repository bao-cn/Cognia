import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="container-page flex min-h-[70vh] flex-col items-center justify-center text-center">
        <p className="font-mono text-[11px] tracking-[0.2em] text-white/25">404</p>
        <h1 className="mt-4 text-[32px] font-medium tracking-tight">这个页面还不存在</h1>
        <p className="mt-3 max-w-md text-[13px] leading-6 text-white/40">
          Cognia 仍在预览阶段，链接可能已经变化。回到首页，或者去 GitHub 看看项目进展。
        </p>
        <Link
          href="/"
          className="mt-7 inline-flex h-10 items-center rounded-full bg-white px-5 text-[12px] font-medium text-black"
        >
          返回首页
        </Link>
      </main>
      <SiteFooter />
    </>
  );
}
