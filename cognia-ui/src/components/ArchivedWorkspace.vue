<script setup lang="ts">
import { ref, watch } from 'vue'
import { IconArrowBackUp, IconChevronRight, IconFolder, IconMessageCircle } from '@tabler/icons-vue'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Button } from '@/components/ui/button'
import { useConversationPage } from '@/stores/chat'
import { useWorkspaces } from '@/stores/workspaces'
import type { WorkspaceEntry } from '../../electron/policy'

const props = defineProps<{ entry: WorkspaceEntry }>()
const spaces = useWorkspaces()
const open = ref(false)
const { items, more, loading, error, load } = useConversationPage(false, props.entry.id)
watch(open, value => { if (value) void load() })
</script>

<template>
  <Collapsible v-model:open="open">
    <div class="flex items-center gap-3 px-4 py-3">
      <CollapsibleTrigger class="flex min-w-0 flex-1 items-center gap-3 rounded-sm text-left">
        <IconChevronRight class="size-4 shrink-0 transition-transform" :class="{ 'rotate-90': open }" />
        <IconFolder class="size-5 shrink-0 text-muted-foreground" />
        <span class="grid min-w-0">
          <span class="truncate text-sm font-medium" data-i18n-skip>{{ entry.name }}</span>
          <span class="text-xs text-muted-foreground">{{ entry.roots.length }} 个文件夹</span>
        </span>
      </CollapsibleTrigger>
      <Button variant="outline" size="sm" :disabled="spaces.unavailable" @click="spaces.setArchived(entry.id, false)">
        <IconArrowBackUp />恢复工作空间
      </Button>
    </div>
    <CollapsibleContent class="space-y-1 px-4 pb-3 pl-12">
      <RouterLink v-for="item in items" :key="item.id" :to="'/chat/' + item.id"
        class="flex items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-muted">
        <IconMessageCircle class="size-4 shrink-0 text-muted-foreground" />
        <span class="truncate" data-i18n-skip>{{ item.title || '未命名对话' }}</span>
      </RouterLink>
      <Button v-if="error" variant="ghost" size="sm" @click="load()">重试</Button>
      <Button v-else-if="more" variant="ghost" size="sm" :disabled="loading" @click="load(true)">查看更多对话</Button>
      <p v-else-if="!items.length" class="px-2 py-1 text-sm text-muted-foreground">暂无对话</p>
    </CollapsibleContent>
  </Collapsible>
</template>
