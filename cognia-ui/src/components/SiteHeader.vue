<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useChatStore } from '@/stores/chat'
import { SidebarTrigger } from '@/components/ui/sidebar'
import WindowActions from '@/components/WindowActions.vue'

const route = useRoute()
const chatStore = useChatStore()
const isChatRoute = computed(() => route.name === 'Chat' || route.name === 'ChatConversation' || route.name === 'ChatTemporary')
const conversationId = computed(() => route.params.conversationId ? String(route.params.conversationId) : null)
const currentConversation = computed(() => conversationId.value
  ? chatStore.conversations.find(item => String(item.id) === conversationId.value)
  : undefined)
const title = computed(() => {
  if (isChatRoute.value) {
    if (route.name === 'ChatTemporary')
      return chatStore.activeTitle || '临时对话'
    if (currentConversation.value?.title)
      return currentConversation.value.title
    if (conversationId.value)
      return chatStore.activeTitle || '对话'
    return chatStore.activeTitle || '新对话'
  }
  return String(route.meta.title ?? 'Cognia')
})
const MAX_HEADER_TITLE = 24
const displayTitle = computed(() => {
  const value = title.value.trim()
  return value.length > MAX_HEADER_TITLE ? `${value.slice(0, MAX_HEADER_TITLE)}…` : value
})
const subtitle = computed(() => {
  if (isChatRoute.value)
    return 'Cognia 可能会出错，请核查重要信息'
  switch (route.name) {
    case 'Skills':
    case 'MyChannels':
      return '频道与技能'
    case 'Discover':
      return '探索社区分享'
    case 'Favorites':
      return '把重要内容留在手边'
    case 'SettingsTeams':
      return '管理团队、成员与公开频道'
    case 'OwnerProfile':
      return '个人与团队主页'
    case 'Download':
      return '选择适合你的客户端'
    case 'Settings':
      return '个性化你的使用体验'
    default:
      return '欢迎回来'
  }
})
</script>

<template>
  <header class="flex h-13 shrink-0 items-center gap-2 border-b transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-13">
    <div class="flex w-full min-w-0 items-center gap-3 px-4 lg:px-6">
      <SidebarTrigger class="-ml-1 shrink-0" />
      <div class="flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
        <h1 class="w-full max-w-[min(50vw,520px)] truncate text-base font-medium" :title="title">
          {{ displayTitle }}
        </h1>
        <p class="w-full truncate text-xs text-muted-foreground">{{ subtitle }}</p>
      </div>
      <WindowActions />
    </div>
  </header>
</template>
