<script setup lang="ts">
import { CheckCheckIcon, ListTodoIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceIcon,
  TraceLine, TraceTitle, TraceDescription,
} from '@/components/ui/trace'

defineProps<{ items: string[], applied?: boolean, finalizing?: boolean }>()
defineEmits<{ remove: [index: number] }>()
</script>

<template>
  <Trace v-if="items.length">
    <TraceCollapsible :default-open="!applied">
      <TraceCollapsibleTrigger>
        <TraceLine>
          <TraceIcon><CheckCheckIcon v-if="applied" /><ListTodoIcon v-else /></TraceIcon>
          <TraceTitle>{{ applied ? '已采纳的引导' : finalizing ? '回答结束后继续发送' : '等待下一步采纳' }}</TraceTitle>
          <TraceDescription>{{ items.length }}</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <ul class="max-h-32 space-y-1 overflow-auto">
          <li v-for="(item, index) in items" :key="index" class="flex items-center gap-2">
            <span data-i18n-skip class="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm">{{ item }}</span>
            <Button v-if="!applied" type="button" variant="ghost" size="icon-xs" aria-label="撤回补充要求"
              @click="$emit('remove', index)"><XIcon /></Button>
          </li>
        </ul>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
