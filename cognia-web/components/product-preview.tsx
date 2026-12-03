import Image from "next/image";
import {
  ArrowUp,
  ArrowUpRight,
  Bell,
  ChevronDown,
  ChevronRight,
  CirclePlus,
  Compass,
  Download,
  FileText,
  Hash,
  History,
  PanelLeft,
  Link2,
  MessageSquare,
  Paperclip,
  Plus,
  Rss,
  Search,
} from "lucide-react";

const channels = ["Shadcn/vue", "红楼梦", "Aventro Motors", "产品发布计划"];
const sessions = [
  "Cognia 的频道和团队是什么关系？",
  "帮我整理本周的会议纪要",
  "如何把 PDF 上传到知识库？",
  "红楼梦主要人物关系梳理",
];
const sources = [
  { type: "MD", name: "产品概念与术语.md" },
  { type: "MD", name: "频道与团队设计说明.md" },
  { type: "PDF", name: "Cognia 使用手册.pdf" },
];

export function ProductPreview() {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/12 bg-[#0b0c0f] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)]">
      <div className="flex h-9 items-center gap-1.5 border-b border-white/[0.07] bg-[#111319] px-3.5">
        <span className="size-2 rounded-full bg-[#ff5f57]" />
        <span className="size-2 rounded-full bg-[#febc2e]" />
        <span className="size-2 rounded-full bg-[#28c840]" />
        <div className="flex flex-1 items-center justify-center gap-2">
          <Image src="/logo.png" alt="" width={14} height={14} className="size-3.5 rounded" />
          <span className="text-[10px] text-white/45">Cognia · 知识空间</span>
        </div>
        <PanelLeft className="size-3.5 text-white/25" />
      </div>

      <div className="flex h-[540px] sm:h-[610px]">
        <aside className="hidden w-[232px] shrink-0 flex-col border-r border-white/[0.07] bg-[#08090c] px-3 py-3 md:flex">
          <div className="flex items-center gap-2 px-1">
            <Image src="/logo.png" alt="Cognia" width={24} height={24} className="size-6 rounded-md" />
            <span className="text-[13px] font-semibold">Cognia</span>
            <span className="ml-auto rounded-full border border-white/10 px-1.5 py-0.5 text-[8px] text-white/35">Beta</span>
          </div>

          <div className="mt-4 flex items-center gap-1.5">
            <button className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-white px-2.5 text-left text-[10px] font-semibold text-black">
              <CirclePlus className="size-3.5" />
              新建对话
            </button>
            <button className="flex size-8 items-center justify-center rounded-lg border border-white/10 text-white/50">
              <MessageSquare className="size-3.5" />
            </button>
          </div>

          <div className="mt-3 flex h-7 items-center gap-2 rounded-md px-2 text-[10px] text-white/55">
            <Search className="size-3.5" />
            搜索
            <span className="ml-auto rounded border border-white/10 px-1 py-px text-[8px] text-white/25">⌘ K</span>
          </div>
          <div className="mt-0.5 flex h-7 items-center gap-2 rounded-md px-2 text-[10px] text-white/55">
            <Compass className="size-3.5" />
            发现广场
          </div>
          <div className="mt-0.5 flex h-7 items-center gap-2 rounded-md px-2 text-[10px] text-white/85">
            <Hash className="size-3.5" />
            我的频道
          </div>

          <div className="mt-5 px-2 text-[8px] font-medium tracking-[0.12em] text-white/25">频道</div>
          <div className="mt-1.5 space-y-0.5">
            {channels.map((channel) => (
              <div key={channel} className="flex h-7 items-center gap-2 rounded-md px-2 text-[10px] text-white/55">
                <Rss className="size-3 shrink-0 text-white/25" />
                <span className="truncate">{channel}</span>
                {channel === "产品发布计划" ? (
                  <span className="ml-auto rounded-sm bg-white/[0.06] px-1 text-[7px] text-white/30">私有</span>
                ) : null}
              </div>
            ))}
            <div className="flex h-7 items-center gap-2 rounded-md px-2 text-[10px] text-white/35">
              <ChevronRight className="size-3" />
              更多
            </div>
          </div>

          <div className="mt-5 px-2 text-[8px] font-medium tracking-[0.12em] text-white/25">最近</div>
          <div className="mt-1.5 space-y-0.5">
            {sessions.map((session) => (
              <div key={session} className="truncate rounded-md px-2 py-1.5 text-[9px] leading-4 text-white/40">
                {session}
              </div>
            ))}
          </div>

          <div className="mt-auto">
            <div className="flex h-8 items-center gap-2 rounded-lg border border-white/[0.08] px-2.5 text-[9px] text-white/45">
              <Download className="size-3.5" />
              下载客户端
              <ArrowUpRight className="ml-auto size-3" />
            </div>
            <div className="mt-2 flex items-center gap-2 px-1 py-1">
              <div className="flex size-7 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-orange-500 text-[10px] font-semibold text-black">
                管
              </div>
              <div className="min-w-0">
                <div className="truncate text-[10px] font-medium text-white/80">系统管理员</div>
                <div className="truncate text-[8px] text-white/30">admin@cognia.local</div>
              </div>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col bg-[#0b0c0f]">
          <div className="relative flex h-11 shrink-0 items-center justify-center border-b border-white/[0.06] px-4">
            <PanelLeft className="absolute left-4 size-3.5 text-white/35" />
            <div className="text-center">
              <div className="text-[10px] font-medium text-white/80">新对话</div>
              <div className="mt-0.5 text-[7px] text-white/25">Cognia 可能会出错，请核查重要信息</div>
            </div>
            <div className="absolute right-4 flex items-center gap-2">
              <Bell className="size-3.5 text-white/40" />
              <span className="size-1.5 rounded-full bg-red-500" />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden px-4 py-4 sm:px-6">
            <div className="mx-auto max-w-[680px]">
              <div className="flex justify-end">
                <div className="max-w-[78%] rounded-2xl rounded-br-md bg-white/[0.09] px-3 py-2 text-[10px] leading-5 text-white/80">
                  Cognia 的频道和团队是什么关系？
                </div>
              </div>

              <div className="mt-3 flex items-start gap-2.5">
                <div className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-[#4d7cff] text-[8px] font-semibold text-white">
                  C
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[8px] text-white/30">
                    <span className="relative flex size-1.5">
                      <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-300/50" />
                      <span className="relative inline-flex size-1.5 rounded-full bg-emerald-300/80" />
                    </span>
                    <ChevronRight className="size-2.5" />
                    已思考 2 秒
                  </div>
                  <p className="mt-1 text-[10px] leading-[1.7] text-white/75">
                    团队负责成员与协作，频道才是知识的基本单位。一个团队可以有多个频道；个人也可以直接创建频道，不需要先建团队。
                  </p>
                  <p className="mt-1 text-[10px] leading-[1.7] text-white/75">
                    频道可以公开或私有，公开频道还能被其他团队发现和订阅。
                  </p>

                  <div className="mt-2.5 flex items-center gap-1.5 text-[8px] text-white/25">
                    <Link2 className="size-2.5" />
                    引用 3 个来源
                  </div>
                  <div className="mt-1 overflow-hidden rounded-lg border border-white/[0.07]">
                    {sources.map((source, index) => (
                      <div
                        key={source.name}
                        className="flex items-center gap-2 border-b border-white/[0.05] px-2 py-1.5 last:border-0"
                      >
                        <span className="w-3 text-right text-[8px] text-white/25">{index + 1}</span>
                        <span className="rounded border border-white/10 px-1 text-[7px] uppercase text-white/35">
                          {source.type}
                        </span>
                        <span className="truncate text-[8px] text-white/55">{source.name}</span>
                        <FileText className="ml-auto size-2.5 shrink-0 text-white/20" />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="shrink-0 px-3 pb-3 sm:px-4">
            <div className="mx-auto max-w-[740px] rounded-2xl border border-white/10 bg-[#13151b] p-2.5 shadow-xl shadow-black/20">
              <div className="flex items-center px-1 text-[9px] text-white/30">
                发消息或创建任务，/ 调用指令，@ 文件或对话
                <span className="ml-1 inline-block h-2.5 w-px animate-pulse bg-[#a8c0ff]/60" />
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <div className="flex size-5 items-center justify-center rounded-full border border-white/10 text-white/45">
                  <Plus className="size-3" />
                </div>
                <div className="flex items-center gap-1 px-1.5 py-0.5 text-[8px] text-white/35">
                  <Paperclip className="size-2.5" />
                  工作区内修改
                </div>
                <div className="flex-1" />
                <div className="flex items-center gap-1 text-[8px] text-white/45">
                  DeepSeek-V4.1-Flash
                  <span className="text-white/25">High</span>
                  <ChevronDown className="size-2.5 text-white/25" />
                </div>
                <div className="flex size-6 items-center justify-center rounded-full bg-[#4d7cff] text-white">
                  <ArrowUp className="size-3.5" />
                </div>
              </div>
            </div>
            <div className="mx-auto mt-1.5 flex max-w-[740px] items-center justify-between px-1 text-[7px] text-white/25">
              <span className="flex items-center gap-1">
                <History className="size-2.5" /> 2 轮 · 6 步
              </span>
              <span className="flex items-center gap-1">
                <span className="relative flex size-1.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400/50" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-emerald-400" />
                </span>
                知识库已连接
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
