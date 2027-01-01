<script setup lang="ts">
import SidebarTip from '@/components/SidebarTip.vue'
import ConversationRow from './ConversationRow.vue'
import { useWorkspaces } from '@/stores/workspaces'
import { useChatTasks } from '@/stores/chat-tasks'
import { useChatStore } from '@/stores/chat'
import { computed, ref } from 'vue'
import { useIntersectionObserver } from '@vueuse/core'
import { IconChevronDown, IconMessagePlus, IconArchive } from '@tabler/icons-vue'
import { SidebarGroup, SidebarGroupLabel, SidebarMenu } from '@/components/ui/sidebar'
import { Button } from '@/components/ui/button'
const emit = defineEmits<{ 'new': [] }>()
const isMenuCollapsed = ref(false)
const chat = useChatStore()
const spaces = useWorkspaces()
const tasks = useChatTasks()
const items = computed(() => tasks.withRunning(chat.conversations).filter(c => !spaces.archivedIds.has(c.workspaceId ?? 'default')))
const sentinel = ref<HTMLElement>()
useIntersectionObserver(sentinel, ([entry]) => {
  if (entry?.isIntersecting && !chat.error && !isMenuCollapsed.value) void chat.loadMore()
})
function onScroll(event: Event) {
  const el = event.currentTarget as HTMLElement
  if (!chat.error && el.scrollTop + el.clientHeight >= el.scrollHeight - 120) void chat.loadMore()
}
</script>

<template>
  <SidebarGroup class="group-data-[collapsible=icon]:hidden flex min-h-20 flex-1 flex-col overflow-hidden">
    <SidebarGroupLabel class="group/label flex h-auto min-h-6 w-full gap-1 p-0">
      <span class="shrink-0">最近</span>

      <SidebarTip text="折叠或展开最近会话">
        <Button variant="ghost" size="icon"
          class="size-6 shrink-0 opacity-0 pointer-events-none transition-opacity duration-200 group-hover/label:opacity-100 group-hover/label:pointer-events-auto focus-visible:opacity-100"
          :aria-expanded="!isMenuCollapsed" aria-label="折叠或展开最近会话" @click="isMenuCollapsed = !isMenuCollapsed">
          <IconChevronDown class="size-4 transition-transform duration-300" :class="{ 'rotate-180': isMenuCollapsed }" />
        </Button>
      </SidebarTip>

      <div class="flex-1" />

      <SidebarTip text="查看归档">
        <Button variant="ghost" size="icon"
          class="size-6 shrink-0 opacity-0 pointer-events-none transition-opacity duration-200 group-hover/label:opacity-100 group-hover/label:pointer-events-auto focus-visible:opacity-100"
          aria-label="查看归档" @click="$router.push('/archive')">
          <IconArchive class="size-4" />
        </Button>
      </SidebarTip>

      <SidebarTip text="新建会话">
        <Button variant="ghost" size="icon"
          class="size-6 shrink-0 opacity-0 pointer-events-none transition-opacity duration-200 group-hover/label:opacity-100 group-hover/label:pointer-events-auto focus-visible:opacity-100"
          aria-label="新建会话" @click="emit('new')">
          <IconMessagePlus class="size-4" />
        </Button>
      </SidebarTip>
    </SidebarGroupLabel>
    <div class="grid min-h-0 flex-1 transition-[grid-template-rows,opacity] duration-300 ease-in-out" :class="isMenuCollapsed
        ? 'grid-rows-[0fr] opacity-0'
        : 'grid-rows-[1fr] opacity-100'
      ">
      <div class="min-h-0 overflow-y-auto pr-1" @scroll.passive="onScroll">
        <SidebarMenu>
          <ConversationRow v-for="item in items" :key="item.id" :item="item" />
        </SidebarMenu>
        <div v-if="!isMenuCollapsed && !chat.loading && chat.more && spaces.archivedIds.size" ref="sentinel" class="h-px" />
        <button v-if="chat.error" class="p-2 text-xs" @click="chat.loadConversations()">加载失败，重试</button>
      </div>
    </div>

  </SidebarGroup>
</template>
