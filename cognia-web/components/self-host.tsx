import { ArrowUpRight, Check, Container, Database, LockKeyhole, Terminal } from "lucide-react";
import { GithubIcon } from "@/components/icons";
import { siteConfig } from "@/lib/site";
import { SectionHeading } from "@/components/section-heading";

const points = [
  {
    icon: Container,
    title: "一条命令启动",
    description: "Web、API、Web、API、PostgreSQL/pgvector、Redis 与 S3 对象存储由 Compose 一起编排。",
  },
  {
    icon: Database,
    title: "数据完全自持",
    description: "数据库和对象存储都在自己的服务器或私有云上，不经过第三方。",
  },
  {
    icon: LockKeyhole,
    title: "后台完成配置",
    description: "对象存储、邮件、OAuth、模型与权限都可以在管理后台配置，无需改配置文件。",
  },
];

export function SelfHost() {
  return (
    <section id="self-host" className="relative scroll-mt-24 overflow-hidden py-20 sm:py-28">
      <div className="pointer-events-none absolute right-[-10%] top-20 size-[32rem] rounded-full bg-[radial-gradient(circle,rgba(120,100,190,0.1),transparent_68%)] blur-2xl" />
      <div className="container-page relative grid gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
        <div className="reveal">
          <SectionHeading
            eyebrow="自托管"
            title="部署在自己的服务器上"
            description="Cognia 从第一天就按自托管设计。数据不出门，也没有必须依赖的 SaaS 或隐藏的云服务。"
          />
          <div className="mt-8 space-y-5">
            {points.map((point, index) => (
              <div
                key={point.title}
                className="reveal-item group flex gap-3 rounded-xl p-1 transition duration-300 hover:bg-white/[0.025]"
                style={{ animationDelay: `${index * 40}ms` }}
              >
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-[#a8c0ff] transition duration-300 group-hover:border-[#a8c0ff]/30 group-hover:bg-[#a8c0ff]/10">
                  <point.icon className="size-4" strokeWidth={1.7} />
                </span>
                <div>
                  <div className="text-[13px] font-medium text-white/80">{point.title}</div>
                  <p className="mt-1 text-[12.5px] leading-6 text-white/48">{point.description}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <a
              href={`${siteConfig.github}#readme`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-5 text-[12px] font-medium text-black transition hover:bg-white/90"
            >
              查看部署文档 <ArrowUpRight className="size-3.5" />
            </a>
            <a
              href={siteConfig.github}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-full border border-white/12 px-5 text-[12px] font-medium text-white/70 transition hover:bg-white/[0.05] hover:text-white"
            >
              <GithubIcon className="size-3.5" /> 源码
            </a>
          </div>
        </div>

        <div className="reveal relative">
          <div aria-hidden className="pointer-events-none absolute -inset-6 rounded-[28px] bg-[radial-gradient(60%_60%_at_60%_30%,rgba(120,145,220,0.18),transparent_72%)] blur-2xl" />
          <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0a0b0f] shadow-2xl shadow-black/50">
          <div aria-hidden className="terminal-scan pointer-events-none absolute inset-x-0 top-0 h-24" />
          <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
            <Terminal className="size-3.5 text-white/35" />
            <span className="font-mono text-[10px] text-white/40">deploy.sh</span>
            <span className="ml-auto flex items-center gap-1.5 text-[9px] text-emerald-300/60">
              <span className="size-1.5 rounded-full bg-emerald-400" /> self-hosted
            </span>
          </div>
          <pre className="overflow-x-auto p-5 font-mono text-[11px] leading-6 text-white/55">
            <code>
              <span className="text-white/25"># 1. 克隆仓库</span>
              {"\n"}git clone https://github.com/bao-cn/Cognia.git
              {"\n"}cd Cognia
              {"\n\n"}
              <span className="text-white/25"># 2. 准备环境变量</span>
              {"\n"}cp .env.example .env
              {"\n\n"}
              <span className="text-white/25"># 3. 启动全部服务</span>
              {"\n"}docker compose up -d
              {"\n\n"}
              <span className="text-emerald-300/70"># web</span>{" "}
              <span className="text-white/35">http://localhost:8088</span>
              {"\n"}
              <span className="text-emerald-300/70"># api</span>{" "}
              <span className="caret text-white/35">http://localhost:8080</span>
            </code>
          </pre>
          <div className="grid grid-cols-3 border-t border-white/[0.06] text-center">
            {[
              ["MIT", "License"],
              ["Docker", "Compose"],
              ["S3", "Compatible"],
            ].map(([top, bottom]) => (
              <div key={top} className="border-r border-white/[0.06] py-3 last:border-0">
                <div className="text-[11px] font-medium text-white/70">{top}</div>
                <div className="mt-0.5 text-[8px] uppercase tracking-[0.14em] text-white/25">{bottom}</div>
              </div>
            ))}
          </div>
          </div>
        </div>
      </div>

      <div className="container-page mt-16">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["高校课题组", "论文、项目资料与师兄师姐的经验，集中在一个可检索的频道。"],
            ["学生团队", "比赛、社团、实验室，低门槛协作，不需要复杂组织架构。"],
            ["初创公司", "产品文档、客服知识与内部 SOP，部署在自己的云上。"],
            ["研发组织", "代码之外的架构决策、故障复盘与运维手册，随问随取。"],
          ].map(([title, description]) => (
            <div key={title} className="reveal-item group rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 transition duration-300 hover:-translate-y-0.5 hover:border-white/[0.13] hover:bg-white/[0.035]">
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-white/75">
                <Check className="size-3 text-[#a8c0ff]/70 transition group-hover:text-emerald-300/80" /> {title}
              </div>
              <p className="mt-2 text-[11.5px] leading-5 text-white/45">{description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
