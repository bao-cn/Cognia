<script setup lang="ts">
import SidebarTip from '@/components/SidebarTip.vue'
import { computed } from 'vue'
import { LoaderCircleIcon, ShieldAlertIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useChatTasks } from '@/stores/chat-tasks'
import { useWorkspaces } from '@/stores/workspaces'

const props = defineProps<{ workspaceId?: string, visibleIds?: Set<string> }>()
const tasks = useChatTasks()
const spaces = useWorkspaces()
const labels = { approval: '等待授权', running: '正在执行', unread: '任务结果未读' }
const indicators = computed(() => {
  const ids = props.workspaceId ? [props.workspaceId] : spaces.visible.map(entry => entry.id)
  return (['approval', 'running', 'unread'] as const).flatMap(kind => {
    const hidden = ids.flatMap(id => tasks.workspaceActivity.get(id)?.[kind] ?? [])
      .filter(id => !props.visibleIds?.has(id))
    if (!hidden.length) return []
    const label = hidden.length + ' 个对话' + labels[kind]
    return [{ kind, target: hidden[0], label }]
  })
})
</script>

<template>
  <div v-if="indicators.length" class="flex shrink-0 items-center gap-0.5" :data-workspace-activity="workspaceId ?? 'all'">
    <SidebarTip v-for="item in indicators" :key="item.kind" :text="item.label + '，点击查看'">
      <Button type="button" variant="ghost" size="icon-xs"
        class="size-5" :data-activity="item.kind" :aria-label="item.label"
        @click.stop="$router.push({ name: 'ChatConversation', params: { conversationId: item.target } })">
        <ShieldAlertIcon v-if="item.kind === 'approval'" class="size-4 text-amber-500" />
        <LoaderCircleIcon v-else-if="item.kind === 'running'" class="size-4 animate-spin text-muted-foreground" />
        <span v-else class="size-2 rounded-full bg-blue-500" />
      </Button>
    </SidebarTip>
  </div>
</template>
