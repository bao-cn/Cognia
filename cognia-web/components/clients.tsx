import {
  ArrowUpRight,
  Check,
  Download,
  MonitorSmartphone,
  Plug,
  QrCode,
  Smartphone,
} from "lucide-react";
import { SectionHeading } from "@/components/section-heading";
import { siteConfig } from "@/lib/site";

const platforms = ["Windows", "macOS", "Linux"];
const releasesUrl = `${siteConfig.github}/releases`;
const betaUrl = `${siteConfig.github}/blob/dev/docs/beta-release.md`;
const mcpUrl = `${siteConfig.github}/blob/dev/docs/MCP.md`;
const mobileUrl = `${siteConfig.github}/blob/dev/cognia-mobile/README.md`;

const qrCells = [
  1, 1, 1, 0, 1, 0, 1, 1, 1,
  1, 0, 1, 0, 0, 1, 1, 0, 1,
  1, 1, 1, 0, 1, 0, 1, 1, 1,
  0, 0, 0, 1, 0, 1, 0, 0, 0,
  1, 0, 1, 1, 0, 0, 1, 0, 1,
  0, 1, 0, 0, 1, 1, 0, 1, 0,
  1, 1, 1, 0, 1, 0, 1, 1, 1,
  1, 0, 1, 0, 0, 1, 1, 0, 1,
  1, 1, 1, 0, 1, 0, 1, 1, 1,
];

export function Clients() {
  return (
    <section id="clients" className="relative scroll-mt-24 border-y border-white/[0.06] bg-white/[0.015] py-20 sm:py-28">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#a8c0ff]/25 to-transparent" />
      <div className="container-page relative">
        <div className="reveal">
          <SectionHeading
            eyebrow="客户端与扩展"
            title="桌面、手机，或你的 AI 工作流"
            description="网页端之外，Cognia 还提供桌面工作台、手机控制，以及可被 Claude、Cursor 等 MCP 客户端调用的知识库接口。"
          />
        </div>

        <div className="mt-12 grid gap-4 lg:grid-cols-3">
          <article className="reveal-item group relative overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0b0c10] p-6 transition duration-300 hover:-translate-y-1 hover:border-[#a8c0ff]/20 sm:p-8 lg:col-span-2">
            <div className="flex flex-col gap-8 sm:flex-row sm:items-start sm:justify-between">
              <div className="max-w-md">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl border border-[#a8c0ff]/20 bg-[#a8c0ff]/10 text-[#cfe0ff]">
                    <MonitorSmartphone className="size-4" strokeWidth={1.7} />
                  </span>
                  <div>
                    <h3 className="text-[17px] font-medium text-white/90">桌面端</h3>
                    <p className="text-[10px] uppercase tracking-[0.16em] text-white/30">Electron · Beta</p>
                  </div>
                </div>
                <p className="mt-5 text-[13px] leading-6 text-white/50">
                  独立窗口运行，保留本地工作空间、本地 Skills 与可校验的文件卡片。登录后获得可撤销的加密设备会话，适合长时间研究与文件处理。
                </p>
                <div className="mt-5 flex flex-wrap items-center gap-2">
                  {platforms.map((platform) => (
                    <span key={platform} className="rounded-full border border-white/10 bg-white/[0.025] px-2.5 py-1 text-[10px] text-white/50">
                      {platform}
                    </span>
                  ))}
                  <span className="rounded-full border border-emerald-400/15 bg-emerald-400/[0.06] px-2.5 py-1 text-[10px] text-emerald-300/75">
                    x64 / arm64
                  </span>
                </div>
              </div>

              <div className="relative w-full max-w-[280px] shrink-0 overflow-hidden rounded-xl border border-white/[0.08] bg-[#08090b]">
                <div className="flex items-center gap-1.5 border-b border-white/[0.06] px-3 py-2.5">
                  <span className="size-2 rounded-full bg-[#ff5f57]/70" />
                  <span className="size-2 rounded-full bg-[#febc2e]/70" />
                  <span className="size-2 rounded-full bg-[#28c840]/70" />
                  <span className="ml-2 text-[9px] text-white/30">Cognia · 工作空间</span>
                </div>
                <div className="space-y-2 p-3">
                  {[
                    ["本地 Skills", "3 个已启用"],
                    ["工作空间", "research-2026"],
                    ["文件卡片", "2 个可恢复结果"],
                  ].map(([title, detail]) => (
                    <div key={title} className="flex items-center gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2">
                      <span className="size-1.5 rounded-full bg-[#a8c0ff]/70" />
                      <span className="min-w-0 flex-1 truncate text-[10px] text-white/60">{title}</span>
                      <span className="shrink-0 text-[9px] text-white/30">{detail}</span>
                    </div>
                  ))}
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-400/10 bg-emerald-400/[0.04] px-2.5 py-2 text-[9px] text-emerald-300/70">
                    <Check className="size-3" /> 设备会话已加密保存
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href={releasesUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-shine inline-flex h-10 items-center gap-2 rounded-full bg-white px-5 text-[12px] font-medium text-black transition hover:bg-white/90"
              >
                <Download className="size-3.5" /> 下载 Beta 客户端
                <ArrowUpRight className="size-3.5 opacity-50" />
              </a>
              <a href={betaUrl} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full border border-white/12 px-5 text-[12px] font-medium text-white/60 transition hover:bg-white/[0.05] hover:text-white">
                构建与签名说明
              </a>
            </div>
          </article>

          <article className="reveal-item group relative overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0b0c10] p-6 transition duration-300 hover:-translate-y-1 hover:border-[#a8c0ff]/20 sm:p-8">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl border border-[#a8c0ff]/20 bg-[#a8c0ff]/10 text-[#cfe0ff]">
                <Smartphone className="size-4" strokeWidth={1.7} />
              </span>
              <div>
                <h3 className="text-[17px] font-medium text-white/90">手机控制</h3>
                <p className="text-[10px] uppercase tracking-[0.16em] text-white/30">Android · iOS</p>
              </div>
            </div>
            <p className="mt-5 text-[13px] leading-6 text-white/50">
              手机扫描桌面端二维码即可连接。不用重新登录、不保存模型密钥；任务通过加密中继下发，高风险操作回到电脑确认。
            </p>
            <div className="mt-6 flex items-center gap-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              <div className="grid size-[86px] shrink-0 grid-cols-3 gap-0.5 rounded-lg bg-white p-2">
                {qrCells.map((filled, index) => (
                  <span key={index} className={`aspect-square rounded-[1px] ${filled ? "bg-[#0b0c10]" : "bg-transparent"}`} />
                ))}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/70">
                  <QrCode className="size-3.5 text-[#a8c0ff]/70" /> 扫码连接电脑
                </div>
                <p className="mt-1.5 text-[10px] leading-5 text-white/35">
                  二维码 2 分钟有效
                  <br />
                  一次性凭据，请勿转发
                </p>
              </div>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a
                href={releasesUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-10 items-center gap-2 rounded-full border border-white/12 px-4 text-[12px] font-medium text-white/70 transition hover:bg-white/[0.05] hover:text-white"
              >
                查看移动端安装包 <ArrowUpRight className="size-3.5 opacity-50" />
              </a>
              <a href={mobileUrl} target="_blank" rel="noreferrer" className="text-[11px] text-white/35 transition hover:text-white/65">
                使用说明
              </a>
            </div>
          </article>

          <article className="reveal-item group relative overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0b0c10] p-6 transition duration-300 hover:-translate-y-1 hover:border-[#a8c0ff]/20 sm:p-8 lg:col-span-3">
            <div className="flex flex-col gap-7 lg:flex-row lg:items-center">
              <div className="max-w-xl">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-9 items-center justify-center rounded-xl border border-[#a8c0ff]/20 bg-[#a8c0ff]/10 text-[#cfe0ff]">
                    <Plug className="size-4" strokeWidth={1.7} />
                  </span>
                  <div>
                    <h3 className="text-[17px] font-medium text-white/90">MCP Server</h3>
                    <p className="text-[10px] uppercase tracking-[0.16em] text-white/30">OAuth 2.1 · PKCE · Streamable HTTP</p>
                  </div>
                </div>
                <p className="mt-4 text-[13px] leading-6 text-white/50">
                  把频道与知识库接入 Claude、Cursor 等支持 MCP 的客户端。用户通过浏览器授权，权限由 OAuth scope 与账号角色共同约束；管理员可以在控制台管理客户端、同意记录与撤销授权。
                </p>
                <div className="mt-5 flex flex-wrap gap-2 text-[10px] text-white/40">
                  {["查看订阅与频道", "读取文档", "订阅 / 取消订阅", "新建目录与上传文件"].map((item) => (
                    <span key={item} className="rounded-full border border-white/10 px-2.5 py-1">{item}</span>
                  ))}
                </div>
              </div>

              <div className="flex flex-1 flex-wrap items-center justify-center gap-3 lg:justify-end">
                {["Claude", "Cursor", "任意 MCP 客户端"].map((client) => (
                  <span key={client} className="rounded-xl border border-white/10 bg-white/[0.025] px-3 py-2 text-[11px] text-white/55">
                    {client}
                  </span>
                ))}
                <span className="hidden text-white/20 sm:inline">→</span>
                <span className="rounded-xl border border-[#a8c0ff]/20 bg-[#a8c0ff]/[0.07] px-3 py-2 text-[11px] text-[#cfe0ff]/80">
                  OAuth 授权
                </span>
                <span className="hidden text-white/20 sm:inline">→</span>
                <span className="rounded-xl border border-white/10 bg-white/[0.025] px-3 py-2 font-mono text-[11px] text-white/55">
                  /mcp
                </span>
              </div>
              <div className="flex shrink-0 flex-wrap gap-3">
                <a
                  href={mcpUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-full border border-white/12 px-5 text-[12px] font-medium text-white/70 transition hover:bg-white/[0.05] hover:text-white"
                >
                  MCP 接入手册 <ArrowUpRight className="size-3.5 opacity-50" />
                </a>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
