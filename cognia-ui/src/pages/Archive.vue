<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { supportsAgent } from '@/api/desktop-agent'
import { useWorkspaces } from '@/stores/workspaces'
import ArchivedWorkspace from '@/components/ArchivedWorkspace.vue'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from 'vue-sonner'
import { IconArchive, IconArrowBackUp, IconClock, IconMessageCircle } from '@tabler/icons-vue'
import { chatApi } from '@/api'
import { useIntersectionObserver } from '@vueuse/core'
import { useConversationPage, useChatStore } from '@/stores/chat'
import type { ChatConversation } from '@/types/api'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Spinner } from '@/components/ui/spinner'

const router = useRouter()
const spaces = useWorkspaces()
const { items, loading, more, error, load } = useConversationPage(true)
const chat = useChatStore()
const restoring = ref<string | null>(null)
const sentinel = ref<HTMLElement>()
useIntersectionObserver(sentinel, ([entry]) => {
  if (entry?.isIntersecting && !error.value) void load(true)
})

async function restore(item: ChatConversation) {
  restoring.value = item.id
  try {
    await chatApi.archiveConversation(item.id, false)
    await Promise.all([load(), chat.loadConversations()])
    toast.success('对话已恢复')
  } catch (err: any) {
    toast.error(err?.message || '恢复对话失败')
  } finally {
    restoring.value = null
  }
}

onMounted(() => load())
</script>

<template>
  <div class="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 md:p-6">
    <h1 class="flex items-center gap-2 text-xl font-semibold">
      <IconArchive class="size-5 text-muted-foreground" />
      {{ supportsAgent ? '归档' : '归档对话' }}
    </h1>
    <Tabs default-value="conversations">
      <TabsList v-if="supportsAgent">
        <TabsTrigger value="conversations">对话</TabsTrigger>
        <TabsTrigger value="projects">工作空间</TabsTrigger>
      </TabsList>
      <TabsContent value="conversations" class="space-y-4">
        <p class="text-sm text-muted-foreground">已归档的对话可以查看，恢复后可继续对话。</p>
        <div v-if="loading && !items.length" class="flex h-48 items-center justify-center rounded-xl border bg-card">
          <Spinner class="size-6" />
        </div>
        <div v-else-if="items.length === 0 && !error" class="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-card py-16 text-center">
          <IconArchive class="size-8 text-muted-foreground" />
          <p class="text-sm font-medium">暂无归档对话</p>
          <p class="text-xs text-muted-foreground">在最近对话的更多操作中选择“归档”即可移到这里。</p>
        </div>
        <div v-else class="divide-y overflow-hidden rounded-xl border bg-card">
          <div v-for="item in items" :key="item.id" class="flex flex-wrap items-center gap-3 px-4 py-3">
            <IconMessageCircle class="size-4 shrink-0 text-muted-foreground" />
            <button class="min-w-0 flex-1 text-left" @click="router.push(`/chat/${item.id}`)">
              <p class="truncate text-sm font-medium hover:underline">{{ item.title || '未命名对话' }}</p>
              <p class="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                <IconClock class="size-3" />
                更新于 {{ item.updateTime || '—' }}
              </p>
            </button>
            <Badge variant="secondary">已归档</Badge>
            <Button variant="outline" size="sm" :disabled="restoring === item.id" @click="restore(item)">
              <Spinner v-if="restoring === item.id" class="mr-1 size-3" />
              <IconArrowBackUp v-else class="mr-1 size-3.5" />
              恢复
            </Button>
          </div>
        </div>
        <Button v-if="error" variant="ghost" @click="load()">重试</Button>
        <div v-else-if="more && !loading" ref="sentinel" class="h-2" />
      </TabsContent>
      <TabsContent v-if="supportsAgent" value="projects" class="space-y-4">
        <p class="text-sm text-muted-foreground">本机已归档的工作空间和对话不会显示在侧栏。展开项目可查看对话，单独归档的对话仍保留在「对话」中。</p>
        <div v-if="spaces.archived.length" class="divide-y rounded-xl border bg-card">
          <ArchivedWorkspace v-for="entry in spaces.archived" :key="entry.id" :entry="entry" />
        </div>
        <div v-else class="flex flex-col items-center gap-2 rounded-xl border border-dashed p-12 text-center">
          <IconArchive class="size-8 text-muted-foreground" />
          <p class="text-sm font-medium">暂无归档工作空间</p>
          <p class="text-xs text-muted-foreground">右键点击侧栏中的自建工作空间，选择「归档工作空间」。</p>
        </div>
      </TabsContent>
    </Tabs>
  </div>
</template>
