<script setup lang="ts">
import SidebarTip from '@/components/SidebarTip.vue'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { IconPin, IconPinned, IconArchive, IconDots, IconMessage, IconPinFilled, IconStarFilled } from '@tabler/icons-vue'
import { chatApi, favoriteApi } from '@/api'
import { LoaderCircleIcon, ShieldAlertIcon } from '@lucide/vue'
import { useChatTasks } from '@/stores/chat-tasks'
import { useChatStore } from '@/stores/chat'
import type { ChatConversation } from '@/types/api'
import { ContextMenu, ContextMenuTrigger, ContextMenuContent } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent } from '@/components/ui/dropdown-menu'
import { SidebarMenuItem, SidebarMenuButton, useSidebar } from '@/components/ui/sidebar'
import ConversationMenu from './ConversationMenu.vue'

const props = defineProps<{ item: ChatConversation, compact?: boolean }>()
const chat = useChatStore()
const tasks = useChatTasks()
const task = computed(() => tasks.find(String(props.item.id)))
const route = useRoute()
const router = useRouter()
const { isMobile } = useSidebar()
const busy = ref(false)
const hovered = ref(false)
const menuOpen = ref(false)
const active = computed(() => String(route.params.conversationId) === String(props.item.id))
const unread = computed(() => !active.value && Object.hasOwn(chat.unread, props.item.id))
const tooltip = computed(() => {
  const title = props.item.title || '未命名对话'
  if (task.value) return title + (task.value.approval ? ' · 等待授权，点击返回对话' : ' · 正在执行')
  return unread.value ? title + ' · 任务结果未读' : title
})
async function act(action: 'archive' | 'favorite' | 'pin') {
  if (busy.value) return
  if (action === 'archive' && task.value) return toast.info('请先完成或停止任务再归档')
  const { id, pinned, favorited } = props.item
  busy.value = true
  try {
    if (action === 'archive') {
      await chat.archiveConversation(id)
      if (active.value) await router.push('/chat')
      toast.success('对话已归档')
      return
    }
    if (action === 'pin') await chatApi.pinConversation(id, !pinned)
    else if (favorited) await favoriteApi.unfavoriteConversation(id)
    else await favoriteApi.favoriteConversation(id)
    await chat.loadConversations()
    toast.success(action === 'pin' ? (pinned ? '已取消置顶' : '已置顶') : (favorited ? '已取消收藏' : '已收藏'))
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '操作失败')
  } finally { busy.value = false }
}
</script>

<template>
  <ContextMenu>
    <ContextMenuTrigger as-child>
      <SidebarMenuItem :data-conversation-id="item.id" class="flex min-w-0 items-center rounded-md hover:bg-sidebar-accent" :class="{ 'bg-sidebar-accent': active }"
        @pointerenter="hovered = true" @pointerleave="hovered = false">
        <SidebarMenuButton as-child :tooltip="tooltip" :size="compact ? 'sm' : 'default'" :is-active="active"
          class="min-w-0 flex-1">
          <RouterLink :to="'/chat/' + item.id" @click="hovered = false">
            <IconPinFilled v-if="item.pinned" class="size-3 shrink-0 text-primary" />
            <IconMessage v-else-if="compact" />
            <span class="min-w-0 truncate" data-i18n-skip>{{ item.title || '未命名对话' }}</span>
            <IconStarFilled v-if="item.favorited" class="size-3 shrink-0 text-amber-500" />
            <span v-if="task" role="status" class="ml-auto shrink-0"
              :aria-label="task.approval ? '等待授权' : '正在执行'">
              <ShieldAlertIcon v-if="task.approval" class="size-4 text-amber-500" />
              <LoaderCircleIcon v-else class="size-4 animate-spin text-muted-foreground" />
            </span>
            <span v-else-if="unread" role="status" aria-label="任务结果未读"
              class="ml-auto mr-1 size-2 shrink-0 rounded-full bg-blue-500" />
          </RouterLink>
        </SidebarMenuButton>
        <div class="shrink-0 items-center gap-0.5 pr-1 flex md:hidden group-has-[:focus-visible]/menu-item:md:flex"
          :class="{ 'md:flex!': hovered || menuOpen }">
          <SidebarTip :text="item.pinned ? '取消置顶' : '置顶'">
            <button type="button" class="quick-action max-md:hidden" :disabled="busy"
              :aria-label="(item.pinned ? '取消置顶 ' : '置顶 ') + item.title"
              @click="act('pin')">
              <IconPinned v-if="item.pinned" /><IconPin v-else />
            </button>
          </SidebarTip>
          <SidebarTip text="归档">
            <button type="button" class="quick-action max-md:hidden" :disabled="busy"
              :aria-label="'归档 ' + item.title" @click="act('archive')"><IconArchive /></button>
          </SidebarTip>
          <DropdownMenu v-model:open="menuOpen">
            <SidebarTip text="更多操作">
              <DropdownMenuTrigger as-child>
                <button type="button" class="quick-action" :aria-label="'对话操作 ' + item.title"><IconDots /></button>
              </DropdownMenuTrigger>
            </SidebarTip>
            <DropdownMenuContent class="w-48 rounded-lg" :side="isMobile ? 'bottom' : 'right'" align="start">
              <ConversationMenu :item="item" :busy="busy" @select="act" />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </SidebarMenuItem>
    </ContextMenuTrigger>
    <ContextMenuContent class="w-48 rounded-lg">
      <ConversationMenu context :item="item" :busy="busy" @select="act" />
    </ContextMenuContent>
  </ContextMenu>
</template>

<style scoped>
.quick-action {
  width: 1.4rem;
  height: 1.4rem;
  border-radius: 0.35rem;
}
.quick-action:hover { background: var(--sidebar-background, var(--sidebar)); }
.quick-action svg { width: 1rem; height: 1rem; margin: auto; }
</style>
