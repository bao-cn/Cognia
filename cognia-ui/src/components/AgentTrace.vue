<script setup lang="ts">
import { computed } from 'vue'
import { BookOpenIcon, PencilIcon, SearchIcon, TerminalIcon, WrenchIcon } from '@lucide/vue'
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger,
  TraceDescription, TraceIcon, TraceLine, TraceTitle,
} from '@/components/ui/trace'
import { Spinner } from '@/components/ui/spinner'
import AgentStepDetails from './AgentStepDetails.vue'
import { executionGroups, groupSummary, type AgentStep } from './agent-steps'

const props = defineProps<{ steps: AgentStep[], notice?: string, awaiting?: string, planning?: boolean, finalizing?: boolean }>()
const icons = { read: BookOpenIcon, search: SearchIcon, write: PencilIcon, command: TerminalIcon, other: WrenchIcon }
const groups = computed(() => executionGroups(props.steps).map((group, index, all) => {
  const last = group.tools.at(-1)!
  const summary = groupSummary(group)
  const outcome = last.state === 'output-denied' ? (last.output === '系统授权已取消' ? last.output : '已拒绝')
    : last.state === 'output-error' ? '未完成' : ''
  const active = index === all.length - 1
  const running = active && (last.state === 'input-available' || props.finalizing || props.planning)
  const status = last.state === 'input-available' && props.awaiting === last.name ? '等待批准'
    : outcome || (active && props.finalizing ? '整理结果' : '')
  return { ...group, ...summary, status, running }
}))
</script>

<template>
  <Trace v-if="steps.length || planning || finalizing || notice" aria-label="执行过程" class="gap-3">
    <template v-if="groups.length">
      <div v-for="(group, i) in groups" :key="group.tools[0]?.toolCallId ?? i" class="min-w-0 space-y-2">
        <p v-if="group.update" data-agent-update data-chat-text data-i18n-skip
          class="text-sm leading-6 [overflow-wrap:anywhere]">{{ group.update }}</p>
        <TraceCollapsible>
          <TraceCollapsibleTrigger data-agent-details>
            <TraceLine :status="group.running ? 'running' : undefined">
              <TraceIcon><Spinner v-if="group.running" /><component :is="icons[group.kind]" v-else /></TraceIcon>
              <TraceTitle data-i18n-skip :title="group.title">{{ group.title }}</TraceTitle>
              <TraceDescription v-if="group.status">{{ group.status }}</TraceDescription>
            </TraceLine>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent>
            <AgentStepDetails :steps="group.steps" :awaiting="awaiting" />
          </TraceCollapsibleContent>
        </TraceCollapsible>
      </div>
    </template>
    <AgentStepDetails v-else-if="steps.length" :steps="steps" />
    <TraceLine v-else-if="planning || finalizing" status="running" role="status">
      <TraceIcon><Spinner /></TraceIcon>
      <TraceTitle>{{ finalizing ? '正在整理结果' : '正在分析任务' }}</TraceTitle>
    </TraceLine>
    <p v-if="notice" role="status" class="text-sm text-amber-700 dark:text-amber-400">{{ notice }}</p>
  </Trace>
</template>
