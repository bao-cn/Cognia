<script setup lang="ts">
import { IconPin, IconPinned, IconArchive, IconStar, IconStarFilled } from '@tabler/icons-vue'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { supportsAgent } from '@/api/desktop-agent'
import type { ChatConversation } from '@/types/api'
import MoveConversation from './MoveConversation.vue'

const props = defineProps<{ item: ChatConversation, context?: boolean, busy: boolean }>()
const emit = defineEmits<{ select: [action: 'pin' | 'favorite' | 'archive'] }>()
const Action = props.context ? ContextMenuItem : DropdownMenuItem
</script>

<template>
  <Action :disabled="busy" @select="emit('select', 'pin')">
    <IconPinned v-if="item.pinned" /><IconPin v-else />{{ item.pinned ? '取消置顶' : '置顶' }}
  </Action>
  <Action :disabled="busy" @select="emit('select', 'favorite')">
    <IconStarFilled v-if="item.favorited" class="text-amber-500" /><IconStar v-else />
    {{ item.favorited ? '取消收藏' : '收藏' }}
  </Action>
  <MoveConversation v-if="supportsAgent" :context="context" :id="item.id" :workspace-id="item.workspaceId" />
  <Action :disabled="busy" @select="emit('select', 'archive')"><IconArchive />归档</Action>
</template>
