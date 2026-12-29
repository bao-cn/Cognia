<script setup lang="ts">
import { ref } from 'vue'
import { BanIcon, BrainIcon, CircleAlertIcon, TerminalIcon, WrenchIcon } from '@lucide/vue'
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription,
  TraceIcon, TraceLine, TraceTitle,
} from '@/components/ui/trace'
import {
  CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockCopyButton, CodeBlockFooter, CodeBlockHeader, CodeBlockTitle,
} from '@/components/ui/code-block'
import { Spinner } from '@/components/ui/spinner'
import { commandPreview, toolTitle, type AgentStep } from './agent-steps'

defineProps<{ steps: AgentStep[], awaiting?: string }>()
const reasoningOpen = ref<boolean>()
</script>

<template>
  <Trace>
    <template v-for="(step, index) in steps" :key="step.type === 'tool' ? step.toolCallId ?? index : 'reasoning'">
      <TraceCollapsible v-if="step.type === 'reasoning'" :open="reasoningOpen ?? (step.state === 'streaming')"
        @update:open="reasoningOpen = $event">
        <TraceCollapsibleTrigger>
          <TraceLine :status="step.state === 'streaming' ? 'running' : undefined">
            <TraceIcon><BrainIcon /></TraceIcon>
            <TraceTitle>{{ step.state === 'streaming' ? '正在思考' : '思考过程' }}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent class="max-h-64 overflow-auto whitespace-pre-wrap text-sm">
          <span data-chat-text data-i18n-skip>{{ step.text }}</span>
        </TraceCollapsibleContent>
      </TraceCollapsible>
      <template v-else-if="step.state === 'input-available'">
        <TraceLine v-if="awaiting !== step.name" status="running" role="status">
          <TraceIcon><Spinner /></TraceIcon>
          <TraceTitle data-i18n-skip>{{ toolTitle(step) }}</TraceTitle>
          <TraceDescription>执行中</TraceDescription>
        </TraceLine>
      </template>
      <TraceLine v-else-if="step.state === 'output-denied'">
        <TraceIcon><BanIcon /></TraceIcon>
        <TraceTitle data-i18n-skip>{{ toolTitle(step) }}</TraceTitle>
        <TraceDescription>{{ step.output === '系统授权已取消' ? step.output : '已拒绝' }}</TraceDescription>
      </TraceLine>
      <TraceCollapsible v-else>
        <TraceCollapsibleTrigger>
          <TraceLine :status="step.state === 'output-error' ? 'error' : undefined">
            <TraceIcon>
              <CircleAlertIcon v-if="step.state === 'output-error'" />
              <TerminalIcon v-else-if="step.name === 'run_command'" />
              <WrenchIcon v-else />
            </TraceIcon>
            <TraceTitle data-i18n-skip>{{ toolTitle(step) }}</TraceTitle>
            <TraceDescription v-if="step.state === 'output-error'">未完成</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent class="space-y-2">
          <CodeBlock v-if="step.name === 'run_command'" size="sm" data-command-result>
            <CodeBlockHeader>
              <CodeBlockTitle>终端</CodeBlockTitle>
              <CodeBlockActions v-if="step.output"><CodeBlockCopyButton :value="step.output" /></CodeBlockActions>
            </CodeBlockHeader>
            <CodeBlockContent v-if="step.input" data-i18n-skip wrap class="max-h-40">{{ commandPreview(step) }}</CodeBlockContent>
            <CodeBlockContent data-i18n-skip wrap class="max-h-64 text-muted-foreground">{{ step.output || '无输出' }}</CodeBlockContent>
            <CodeBlockFooter class="justify-end" :class="{ 'text-destructive': step.state === 'output-error' }">
              <span v-if="step.exit !== undefined">退出码 {{ step.exit }}</span>
              <span>{{ step.state === 'output-error' ? '失败' : '成功' }}</span>
            </CodeBlockFooter>
          </CodeBlock>
          <template v-else>
            <CodeBlock v-if="step.input" size="sm">
              <CodeBlockHeader><CodeBlockTitle data-i18n-skip>{{ step.name }} · 输入</CodeBlockTitle></CodeBlockHeader>
              <CodeBlockContent data-i18n-skip wrap class="max-h-40">{{ step.input }}</CodeBlockContent>
            </CodeBlock>
            <CodeBlock size="sm" :variant="step.state === 'output-error' ? 'destructive' : 'default'">
              <CodeBlockHeader>
                <CodeBlockTitle>输出</CodeBlockTitle>
                <CodeBlockActions v-if="step.output"><CodeBlockCopyButton :value="step.output" /></CodeBlockActions>
              </CodeBlockHeader>
              <CodeBlockContent data-i18n-skip wrap class="max-h-64">{{ step.output || (step.state === 'output-error' ? '执行中断' : '无输出') }}</CodeBlockContent>
            </CodeBlock>
          </template>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </template>
  </Trace>
</template>
