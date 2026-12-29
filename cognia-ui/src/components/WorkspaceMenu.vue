<script setup lang="ts">
import { IconArchive, IconMessagePlus, IconPinned, IconPin, IconSettings, IconTrash } from '@tabler/icons-vue'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useChatTasks } from '@/stores/chat-tasks'
import { useWorkspaces } from '@/stores/workspaces'
import type { WorkspaceEntry } from '../../electron/policy'

const props = defineProps<{ entry: WorkspaceEntry, context?: boolean }>()
const emit = defineEmits<{ create: [], settings: [], remove: [] }>()
const Action = props.context ? ContextMenuItem : DropdownMenuItem
const spaces = useWorkspaces()
const tasks = useChatTasks()
</script>

<template>
  <Action @select="emit('create')"><IconMessagePlus />新建对话</Action>
  <Action :disabled="tasks.inWorkspace(entry.id)" @select="emit('settings')"><IconSettings />工作空间设置</Action>
  <Action @select="spaces.update({ pin: entry.id, pinned: !entry.pinned })">
    <IconPinned v-if="entry.pinned" /><IconPin v-else />{{ entry.pinned ? '取消置顶' : '置顶' }}
  </Action>
  <Action :disabled="tasks.inWorkspace(entry.id)" @select="spaces.setArchived(entry.id, true)"><IconArchive />归档工作空间</Action>
  <Action :disabled="tasks.inWorkspace(entry.id)" variant="destructive" @select="emit('remove')"><IconTrash />删除工作空间</Action>
</template>
