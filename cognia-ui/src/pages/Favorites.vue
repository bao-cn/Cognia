<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { IconMessageCircle, IconStar, IconClock, IconStarOff } from '@tabler/icons-vue'
import type { FavoriteConversation, FavoriteMessage } from '@/types/api'
import { useChatStore } from '@/stores/chat'
import { favoriteApi } from '@/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

const router = useRouter()
const chat = useChatStore()
const loading = ref(true)
const conversations = ref<FavoriteConversation[]>([])
const messages = ref<FavoriteMessage[]>([])
const activeTab = ref('conversations')

async function load() {
  loading.value = true
  try {
    const data = await favoriteApi.list()
    conversations.value = data.conversations
    messages.value = data.messages
  } catch (err: any) {
    toast.error(err?.message || '加载收藏失败')
  } finally {
    loading.value = false
  }
}

async function removeConversation(item: FavoriteConversation) {
  try {
    await favoriteApi.unfavoriteConversation(item.conversationId)
    conversations.value = conversations.value.filter(entry => entry.id !== item.id)
    void chat.loadConversations()
    toast.success('已取消收藏')
  } catch (err: any) {
    toast.error(err?.message || '操作失败')
  }
}

async function removeMessage(item: FavoriteMessage) {
  try {
    await favoriteApi.unfavoriteMessage(item.messageId)
    messages.value = messages.value.filter(entry => entry.id !== item.id)
    toast.success('已取消收藏')
  } catch (err: any) {
    toast.error(err?.message || '操作失败')
  }
}

onMounted(load)
</script>

<template>
  <div class="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 md:p-6">
    <h1 class="flex items-center gap-2 text-xl font-semibold">
      <IconStar class="size-5 text-muted-foreground" />我的收藏
    </h1>
    <Tabs v-model="activeTab">
      <TabsList>
        <TabsTrigger value="conversations">对话</TabsTrigger>
        <TabsTrigger value="messages">消息</TabsTrigger>
      </TabsList>
      <TabsContent v-for="tab in ['conversations', 'messages']" :key="tab" :value="tab" class="space-y-4">
        <p class="text-sm text-muted-foreground">{{ tab === 'conversations' ? '收藏的对话' : '收藏的回答' }} · {{ tab === 'conversations' ? conversations.length : messages.length }}</p>
        <div v-if="loading" class="flex h-48 items-center justify-center rounded-xl border bg-card">
          <Spinner class="size-6" />
        </div>
        <div v-else-if="!(tab === 'conversations' ? conversations.length : messages.length)" class="flex flex-col items-center gap-2 rounded-xl border border-dashed bg-card py-16 text-center">
          <IconStar class="size-8 text-muted-foreground" />
          <p class="text-sm font-medium">{{ tab === 'conversations' ? '还没有收藏对话' : '还没有收藏消息' }}</p>
          <p class="text-xs text-muted-foreground">{{ tab === 'conversations' ? '在侧边栏对话的更多菜单中选择「收藏」。' : '在回答下方点击星标即可收藏。' }}</p>
        </div>
        <div v-else class="divide-y overflow-hidden rounded-xl border bg-card">
          <div v-for="item in (tab === 'conversations' ? conversations : messages)" :key="item.id" class="flex flex-wrap items-center gap-3 px-4 py-3">
            <IconMessageCircle class="size-4 shrink-0 text-muted-foreground" />
            <button class="min-w-0 flex-1 text-left" @click="router.push('/chat/' + item.conversationId)">
              <p class="truncate text-sm font-medium hover:underline">{{ ('messageId' in item ? item.conversationTitle : item.title) || '未命名对话' }}</p>
              <p v-if="'messageId' in item" class="my-1 line-clamp-2 text-sm text-muted-foreground">{{ item.content }}</p>
              <p class="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                <IconClock class="size-3" />收藏于 {{ item.createTime || '—' }}
              </p>
            </button>
            <Badge variant="secondary">已收藏</Badge>
            <Button variant="outline" size="sm" @click="'messageId' in item ? removeMessage(item) : removeConversation(item)">
              <IconStarOff class="mr-1 size-3.5" />取消收藏
            </Button>
          </div>
        </div>
      </TabsContent>
    </Tabs>
  </div>
</template>
