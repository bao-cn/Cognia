<template>
  <div class="relative h-full w-full overflow-hidden rounded-[14px] border border-white/10 bg-[#0b0c0f] text-white shadow-2xl shadow-black/50">
    <div class="flex h-9 items-center gap-2 border-b border-white/[0.07] bg-[#111319] px-3">
      <span class="size-2 rounded-full bg-[#ff5f57]" />
      <span class="size-2 rounded-full bg-[#febc2e]" />
      <span class="size-2 rounded-full bg-[#28c840]" />
      <div class="flex flex-1 items-center justify-center gap-2">
        <img :src="siteStore.logo" :alt="siteStore.siteName" class="size-3.5 rounded" />
        <span class="text-[10px] font-medium text-white/55">{{ siteStore.siteName }}</span>
        <span class="rounded border border-white/10 px-1 py-px text-[7px] uppercase tracking-wider text-white/25">Preview</span>
      </div>
      <IconLayoutSidebar class="size-3.5 text-white/30" />
      <IconDots class="size-3.5 text-white/30" />
    </div>

    <div class="flex h-[calc(100%-2.25rem)]">
      <aside class="hidden w-[228px] shrink-0 flex-col border-r border-white/[0.07] bg-[#08090c] px-3 py-3 sm:flex">
        <div class="flex items-center gap-2 px-1">
          <img :src="siteStore.logo" :alt="siteStore.siteName" class="size-6 rounded-lg" />
          <span class="text-[13px] font-semibold">{{ siteStore.siteName }}</span>
          <span class="ml-auto rounded-full border border-white/10 px-1.5 py-0.5 text-[8px] text-white/35">Beta</span>
        </div>

        <div class="mt-4 flex items-center gap-1.5">
          <button class="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-white px-2.5 text-[10px] font-semibold text-black">
            <IconCirclePlusFilled class="size-3.5" />
            新建对话
          </button>
          <button class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/10 text-white/50">
            <IconMessageCircle class="size-3.5" />
          </button>
        </div>

        <div class="mt-2.5 flex h-7 items-center gap-2 rounded-md px-2 text-[10px] text-white/55">
          <IconSearch class="size-3.5" />
          搜索
          <span class="ml-auto rounded border border-white/10 px-1 py-px text-[8px] text-white/25">⌘ K</span>
        </div>
        <div class="mt-0.5 flex h-7 items-center gap-2 rounded-md px-2 text-[10px] text-white/55">
          <IconCompass class="size-3.5" />
          发现广场
        </div>
        <div class="mt-0.5 flex h-7 items-center gap-2 rounded-md px-2 text-[10px] text-white/80">
          <IconHash class="size-3.5" />
          我的频道
        </div>

        <div class="mt-5 px-2 text-[8px] font-medium text-white/25">频道</div>
        <div class="mt-1.5 space-y-0.5">
          <div v-for="channel in channels" :key="channel.name" class="flex h-7 items-center gap-2 rounded-md px-2 text-[10px] text-white/55">
            <IconRss class="size-3 shrink-0 text-white/25" />
            <span class="truncate">{{ channel.name }}</span>
            <span v-if="channel.private" class="ml-auto rounded-sm bg-white/[0.06] px-1 text-[7px] text-white/30">私有</span>
          </div>
          <div class="flex h-7 items-center gap-2 rounded-md px-2 text-[10px] text-white/35">
            <IconChevronRight class="size-3" />
            更多
          </div>
        </div>

        <div class="mt-5 px-2 text-[8px] font-medium text-white/25">最近</div>
        <div class="mt-1.5 space-y-0.5">
          <div v-for="session in sessions" :key="session" class="truncate rounded-md px-2 py-1.5 text-[9px] leading-4 text-white/40">
            {{ session }}
          </div>
        </div>

        <div class="mt-auto">
          <div class="flex h-8 items-center gap-2 rounded-lg border border-white/[0.08] px-2.5 text-[9px] text-white/45">
            <IconDownload class="size-3.5" />
            下载客户端
            <IconArrowUpRight class="ml-auto size-3" />
          </div>
          <div class="mt-2 flex items-center gap-2 px-1 py-1">
            <div class="flex size-7 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-orange-500 text-[10px] font-semibold text-black">管</div>
            <div class="min-w-0">
              <div class="truncate text-[10px] font-medium text-white/80">系统管理员</div>
              <div class="truncate text-[8px] text-white/30">admin@cognia.local</div>
            </div>
          </div>
        </div>
      </aside>

      <main class="flex min-w-0 flex-1 flex-col bg-[#0b0c0f]">
        <div class="relative flex h-11 shrink-0 items-center justify-center border-b border-white/[0.06] px-4">
          <IconLayoutSidebar class="absolute left-4 size-3.5 text-white/35" />
          <div class="text-center">
            <div class="text-[10px] font-medium text-white/80">新对话</div>
            <div class="mt-0.5 text-[7px] text-white/25">Cognia 可能会出错，请核查重要信息</div>
          </div>
          <div class="absolute right-4 flex items-center gap-2">
            <IconBell class="size-3.5 text-white/40" />
            <span class="size-1.5 rounded-full bg-[#ef4444]" />
          </div>
        </div>

        <div class="min-h-0 flex-1 overflow-hidden px-5 py-4">
          <div class="mx-auto max-w-[650px]">
            <div class="flex justify-end">
              <div class="max-w-[72%] rounded-2xl rounded-br-md bg-white/[0.09] px-3 py-2 text-[10px] leading-5 text-white/80">
                Cognia 的频道和团队是什么关系？
              </div>
            </div>

            <div class="mt-3 flex items-start gap-2">
              <div class="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-[#4d7cff] text-[8px] font-semibold">C</div>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5 text-[8px] text-white/30">
                  <IconChevronRight class="size-2.5" />
                  已思考 2 秒
                </div>
                <p class="mt-1 text-[10px] leading-[1.65] text-white/75">
                  团队负责成员与协作，频道才是知识的基本单位。一个团队可以有多个频道；个人也可以直接创建频道，不需要先建团队。
                </p>
                <p class="mt-1 text-[10px] leading-[1.65] text-white/75">
                  频道可以公开或私有，公开频道还能被其他团队发现和订阅。
                </p>

                <div class="mt-2 flex items-center gap-1.5 text-[8px] text-white/25">
                  <IconLink class="size-2.5" />
                  引用 3
                </div>
                <div class="mt-1 overflow-hidden rounded-lg border border-white/[0.07]">
                  <div v-for="(source, index) in sources" :key="source.name" class="flex items-center gap-2 border-b border-white/[0.05] px-2 py-1.5 last:border-0">
                    <span class="w-3 text-right text-[8px] text-white/25">{{ index + 1 }}</span>
                    <span class="rounded border border-white/10 px-1 text-[7px] uppercase text-white/35">{{ source.type }}</span>
                    <span class="truncate text-[8px] text-white/55">{{ source.name }}</span>
                    <IconFileText class="ml-auto size-2.5 shrink-0 text-white/20" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="shrink-0 px-4 pb-3">
          <div class="mx-auto max-w-[720px] rounded-2xl border border-white/10 bg-[#13151b] p-2.5 shadow-lg shadow-black/20">
            <div class="px-1 text-[9px] text-white/30">发消息或创建任务，/ 调用指令，@ 文件或对话</div>
            <div class="mt-2 flex items-center gap-1.5">
              <div class="flex size-5 items-center justify-center rounded-full border border-white/10 text-white/45">
                <IconPlus class="size-3" />
              </div>
              <div class="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[8px] text-white/35">
                <IconPaperclip class="size-2.5" />
                工作区内修改
              </div>
              <div class="flex-1" />
              <div class="flex items-center gap-1 text-[8px] text-white/45">
                DeepSeek-V4.1-Flash
                <span class="text-white/25">High</span>
                <IconChevronDown class="size-2.5 text-white/25" />
              </div>
              <div class="flex size-6 items-center justify-center rounded-full bg-[#4d7cff] text-white">
                <IconArrowUp class="size-3.5" />
              </div>
            </div>
          </div>
          <div class="mx-auto mt-1.5 flex max-w-[720px] items-center justify-between px-1 text-[7px] text-white/25">
            <span class="flex items-center gap-1"><IconHistory class="size-2.5" /> 2 轮 · 6 步</span>
            <span class="flex items-center gap-1"><span class="size-1.5 rounded-full bg-emerald-400" /> 知识库已连接</span>
          </div>
        </div>
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  IconArrowUp,
  IconArrowUpRight,
  IconBell,
  IconChevronDown,
  IconChevronRight,
  IconCirclePlusFilled,
  IconCompass,
  IconDots,
  IconDownload,
  IconFileText,
  IconHash,
  IconHistory,
  IconLayoutSidebar,
  IconLink,
  IconMessageCircle,
  IconPaperclip,
  IconPlus,
  IconRss,
  IconSearch,
} from '@tabler/icons-vue'
import { useSiteStore } from '@/stores/site'

const siteStore = useSiteStore()

const channels = [
  { name: 'Shadcn/vue' },
  { name: '红楼梦' },
  { name: 'Aventro Motors' },
  { name: '产品发布计划', private: true },
]

const sessions = [
  'Cognia 的频道和团队是什么关系？',
  '帮我整理本周的会议纪要',
  '如何把 PDF 上传到知识库？',
  '红楼梦主要人物关系梳理',
]

const sources = [
  { name: '产品概念与术语.md', type: 'MD' },
  { name: '频道与团队设计说明.md', type: 'MD' },
  { name: 'Cognia 使用手册.pdf', type: 'PDF' },
]
</script>
