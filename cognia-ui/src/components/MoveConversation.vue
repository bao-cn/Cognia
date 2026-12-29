<script setup lang="ts">
import { IconCheck, IconFolderSymlink } from '@tabler/icons-vue'
import { useChatTasks } from '@/stores/chat-tasks'
import { useWorkspaces } from '@/stores/workspaces'
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'

import { ContextMenuItem, ContextMenuSub, ContextMenuSubTrigger, ContextMenuSubContent } from '@/components/ui/context-menu'
const props = defineProps<{ id: string, workspaceId?: string, context?: boolean }>()
const Sub = props.context ? ContextMenuSub : DropdownMenuSub
const Trigger = props.context ? ContextMenuSubTrigger : DropdownMenuSubTrigger
const Content = props.context ? ContextMenuSubContent : DropdownMenuSubContent
const Item = props.context ? ContextMenuItem : DropdownMenuItem
const spaces = useWorkspaces()
const tasks = useChatTasks()
</script>

<template>
  <Sub v-if="spaces.space">
    <Trigger :disabled="spaces.unavailable || !!tasks.find(String(id))"><IconFolderSymlink />移动到工作空间</Trigger>
    <Content class="max-h-72 max-w-64 overflow-auto">
      <Item v-for="entry in spaces.visible" :key="entry.id"
        :disabled="entry.id === (workspaceId ?? 'default')" @select="spaces.move(id, entry.id)">
        <span class="min-w-0 flex-1 truncate" data-i18n-skip>{{ entry.name }}</span>
        <IconCheck v-if="entry.id === (workspaceId ?? 'default')" />
      </Item>
    </Content>
  </Sub>
</template>
