<script setup lang="ts">
import type { AgentProgress } from '../../electron/agent'
import { computed } from 'vue'
import { ActivityIcon, DatabaseIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Progress } from '@/components/ui/progress'
import { duration, turnMetrics } from '@/lib/chat-metrics'
import type { ChatMessageMetrics } from '@/types/api'

const props = defineProps<{ rounds: number, steps: number, progress?: AgentProgress, metrics?: ChatMessageMetrics }>()
const turn = computed(() => turnMetrics(props.metrics?.usage))
const context = computed(() => {
  const info = props.metrics?.context
  if (!info || !(info.maxTokens > 0) || !Number.isFinite(info.usedTokens)) return
  const percent = Math.max(0, Math.min(100, Math.round(info.usedTokens * 100 / info.maxTokens)))
  return { ...info, percent, remaining: Math.max(0, info.maxTokens - info.usedTokens) }
})
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const ring = 2 * Math.PI * 8
const trigger = 'h-7 min-w-0 shrink gap-x-1.5 rounded-full px-2 py-1 text-xs font-normal tabular-nums [&>span]:truncate'
const panel = 'w-76 max-w-[calc(100vw-1.5rem)] max-h-[min(75dvh,var(--reka-hover-card-content-available-height))] overflow-auto rounded-xl p-3.5 text-xs tabular-nums shadow-lg [overflow-wrap:anywhere]'
</script>

<template>
  <div data-chat-metrics :inert="!rounds" :class="{ invisible: !rounds }"
    class="@container flex min-w-0 items-center justify-center gap-x-1 px-2 pt-1 text-muted-foreground">
    <HoverCard :open-delay="80" :close-delay="80">
      <HoverCardTrigger as-child>
        <Button variant="ghost" size="xs" :class="trigger" aria-label="会话统计">
          <ActivityIcon class="size-3.5" />
          <span>{{ rounds }} 轮<template v-if="steps"> · {{ steps }} 个工具步骤</template></span>
          <span v-if="turn?.tps" class="@max-md:hidden">· {{ turn.tps }} tok/s</span>
        </Button>
      </HoverCardTrigger>
      <HoverCardContent side="top" :collision-padding="10" :class="panel" data-meter="session">
        <header><strong>会话统计</strong><span>{{ rounds }} 轮</span></header>
        <dl>
          <dt v-if="steps">累计工具步骤</dt><dd v-if="steps">{{ steps }}</dd>
          <template v-if="progress?.showCounts">
            <dt>本轮规划</dt><dd>{{ progress.steps }}{{ progress.maxSteps ? ' / ' + progress.maxSteps : '' }}</dd>
            <dt>本轮工具步骤</dt><dd>{{ progress.tools }}{{ progress.maxTools ? ' / ' + progress.maxTools : '' }}</dd>
            <dt>规划用量</dt><dd>{{ progress.tokens.toLocaleString() }}{{ progress.budget ? " / " + progress.budget.toLocaleString() : "" }} tok{{ progress.budget ? "" : "（不限）" }}</dd>
            <template v-if="progress.folded"><dt>已折叠</dt><dd>{{ progress.folded }} 条</dd></template>
          </template>
          <template v-else-if="turn?.calls">
            <dt>本轮模型调用</dt><dd>{{ turn.calls }} 次</dd>
            <dt>模型用时</dt><dd>{{ duration(turn.modelMs) }}</dd>
            <template v-if="turn.tools">
              <dt>本轮工具步骤</dt><dd>{{ turn.tools }}</dd>
              <dt>工具用时（含审批）</dt><dd>{{ duration(turn.toolMs) }}</dd>
            </template>
            <dt>回答首 Token（TTFT）</dt><dd>{{ duration(turn.ttftMs) }}</dd>
            <dt>平均输出速度</dt><dd>{{ turn.tps ? turn.tps + ' tok/s' : '—' }}</dd>
          </template>
        </dl>
        <p v-if="metrics?.cache?.hitType === 'SEMANTIC'">本轮命中回答缓存，未调用模型。</p>
        <p v-else-if="turn?.calls">速度按本轮输出量和模型用时计算，包含首 Token 等待时间。</p>
      </HoverCardContent>
    </HoverCard>

    <HoverCard v-if="turn" :open-delay="80" :close-delay="80">
      <HoverCardTrigger as-child>
        <Button variant="ghost" size="xs" :class="trigger" aria-label="本轮 Token 用量">
          <DatabaseIcon class="size-3.5" />
          <span>{{ turn.estimated ? '≈' : '' }}{{ compact.format(turn.total) }} tok</span>
          <span v-if="turn.hitRate != null" class="@max-md:hidden">· 缓存命中 {{ turn.hitRate }}%</span>
        </Button>
      </HoverCardTrigger>
      <HoverCardContent side="top" :collision-padding="10" :class="panel" data-meter="usage">
        <header><strong>本轮 Token 用量</strong><span>{{ turn.estimated ? '≈' : '' }}{{ turn.total.toLocaleString() }} tok</span></header>
        <dl>
          <dt>输入</dt><dd>{{ turn.input.toLocaleString() }} tok</dd>
          <dt>输出</dt><dd>{{ turn.output.toLocaleString() }} tok</dd>
          <template v-if="turn.summary">
            <dt>上下文压缩（估算）</dt><dd>{{ turn.summary.toLocaleString() }} tok</dd>
          </template>
          <template v-if="turn.hits != null">
            <dt>缓存读取</dt><dd>{{ turn.hits.toLocaleString() }} tok</dd>
            <dt>未命中缓存的输入</dt><dd>{{ (turn.input - turn.hits).toLocaleString() }} tok</dd>
            <dt>输入缓存命中率</dt><dd>{{ turn.hitRate }}%</dd>
          </template>
        </dl>
        <p v-if="metrics?.usage?.planning || turn.estimated">
          <template v-if="metrics?.usage?.planning">含 Agent 规划和最终回答。 </template>
          <template v-if="metrics?.usage?.legacy">旧记录仅根据已保存的上下文和回复估算，不含额外的规划调用。</template>
          <template v-else-if="turn.estimated">部分用量为估算值。</template>
        </p>
      </HoverCardContent>
    </HoverCard>

    <HoverCard v-if="context" :open-delay="80" :close-delay="80">
      <HoverCardTrigger as-child>
        <Button variant="ghost" size="xs" :class="trigger" aria-label="上下文用量">
          <svg viewBox="0 0 20 20" class="size-4 -rotate-90" fill="none" stroke="currentColor" stroke-width="2.5">
            <circle cx="10" cy="10" r="8" class="text-muted-foreground/30" />
            <circle cx="10" cy="10" r="8" stroke-linecap="round" class="text-primary"
              :stroke-dasharray="ring" :stroke-dashoffset="ring * (1 - context.percent / 100)" />
          </svg>
          <span>{{ context.percent }}%</span>
        </Button>
      </HoverCardTrigger>
      <HoverCardContent side="top" :collision-padding="10" :class="panel" data-meter="context">
        <header><strong>上下文已用</strong><span>{{ context.percent }}%</span></header>
        <Progress :model-value="context.percent" aria-label="上下文已用" class="mb-3 h-1.5" />
        <dl>
          <dt>已用{{ context.estimated !== false ? '（估算）' : '' }}</dt><dd>{{ context.usedTokens.toLocaleString() }} tok</dd>
          <dt>剩余</dt><dd>{{ context.remaining.toLocaleString() }} tok</dd>
          <dt>窗口上限</dt><dd>{{ context.maxTokens.toLocaleString() }} tok</dd>
          <dt>压缩阈值</dt><dd>{{ context.compressionThreshold != null ? context.compressionThreshold + '%' : '—' }}</dd>
        </dl>
        <p>{{ context.compressed ? '已压缩历史对话' : '未压缩历史对话' }}<span v-if="context.droppedMessages"> · 移出原文 {{ context.droppedMessages }} 条</span></p>
      </HoverCardContent>
    </HoverCard>
  </div>
</template>

<style scoped>
header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .25rem; margin-bottom: .5rem; border-bottom-width: 1px; padding-bottom: .5rem; }
strong { font-weight: 500; }
dl { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, auto); gap: .375rem .75rem; }
dt, p { color: var(--muted-foreground); }
dd { text-align: right; }
p { margin-top: .5rem; border-top-width: 1px; padding-top: .5rem; line-height: 1.6; }
</style>
