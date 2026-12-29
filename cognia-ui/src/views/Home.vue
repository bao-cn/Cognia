<script setup lang="ts">
import { onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppSidebar from '@/components/AppSidebar.vue'
import SiteHeader from '@/components/SiteHeader.vue'
import { useSiteStore } from '@/stores/site'
import { useChatStore } from '@/stores/chat'
import { supportsAgent } from '@/api/desktop-agent'
import { useWorkspaces } from '@/stores/workspaces'
import {
  SidebarInset,
  SidebarProvider,
} from '@/components/ui/sidebar'

const workspaces = useWorkspaces()
const siteStore = useSiteStore()
const chatStore = useChatStore()
const route = useRoute()
const router = useRouter()

function newChat() {
  if (supportsAgent) {
    void workspaces.createConversation('default')
    return
  }
  if (route.name === 'Chat' && !route.query.workspace)
    window.dispatchEvent(new CustomEvent('chat:reset'))
  else
    router.push('/chat')
}

function temporaryChat() {
  if (route.name === 'ChatTemporary')
    window.dispatchEvent(new CustomEvent('chat:reset'))
  else
    router.push('/chat/temporary')
}

onMounted(() => {
  void chatStore.loadConversations().catch(() => {})
})
</script>

<template>
  <SidebarProvider
    class="h-full min-h-0 overflow-hidden"
    :style="{
      '--sidebar-width': 'calc(var(--spacing) * 72)',
      '--header-height': 'calc(var(--spacing) * 12)',
    }"
  >
    <AppSidebar
      variant="inset"
      :isAdmin="false"
      :logo="siteStore.logo"
      :title="siteStore.siteName"
      :badge_status="true"
      :badge_value="'Beta'"
      @new-chat="newChat"
      @temporary-chat="temporaryChat"
    />

    <SidebarInset class="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <SiteHeader class="z-49 shrink-0 rounded-t-xl bg-background" />

      <div class="@container/main flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
        <router-view />
      </div>
    </SidebarInset>

  </SidebarProvider>
</template>
