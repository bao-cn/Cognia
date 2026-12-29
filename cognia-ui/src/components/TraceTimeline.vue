<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue'
import { useIntervalFn } from '@vueuse/core'
import { ActivityIcon, Clock3Icon, SearchIcon, Settings2Icon, ShieldCheckIcon, SparklesIcon, UserIcon, WrenchIcon, XIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockCopyButton, CodeBlockHeader, CodeBlockTitle } from '@/components/ui/code-block'
import { formatMs, within, type Timeline, type Span } from '@/lib/trace-timeline'
import { toolLabel } from './agent-steps'

const props = defineProps<{ trace: Timeline }>()
const kinds = {
  user: { name: '用户', lane: 0, icon: UserIcon, color: 'var(--color-blue-500)' },
  context: { name: '上下文', lane: 0, icon: Settings2Icon, color: 'var(--color-emerald-500)' },
  model: { name: '模型', lane: 1, icon: SparklesIcon, color: 'var(--color-violet-500)' },
  tool: { name: '工具', lane: 2, icon: WrenchIcon, color: 'var(--color-amber-500)' },
  approval: { name: '审批', lane: 0, icon: ShieldCheckIcon, color: 'var(--color-cyan-500)' },
}
const states = { done: '已完成', failed: '失败', denied: '已拒绝', running: '进行中', skipped: '已跳过', stopped: '已停止' }
const now = ref(Date.now())
const { pause } = useIntervalFn(() => { now.value = Date.now() }, 250)
watch(() => props.trace.end, value => { if (value != null) pause() }, { immediate: true })
const duration = computed(() => Math.max(1, props.trace.end ?? (now.value - props.trace.started)))
const elapsed = (s: Span) => Math.max(0, (s.end ?? duration.value) - s.start)
const keyword = ref('')
const start = ref(0)
const end = ref<number>()
const until = computed(() => end.value ?? duration.value)
const ranged = computed(() => !!start.value || end.value != null)
const left = (ms: number) => ms / duration.value * 100 + '%'
const selected = ref<number>()
const tab = ref('概述')
const plot = ref<HTMLElement>()
const list = ref<HTMLElement>()
const color = (s: Span) => ['failed', 'denied'].includes(s.status) ? 'var(--color-red-500)' : kinds[s.kind].color
function pretty(data: unknown): string {
  if (typeof data === 'string') {
    try { return JSON.stringify(JSON.parse(data), null, 2) } catch { return data }
  }
  return JSON.stringify(data ?? null, null, 2)
}
const rows = computed(() => {
  const counts = new Map<number, number>()
  return props.trace.events.map((s, index) => {
    const step = (counts.get(s.round) ?? 0) + 1
    counts.set(s.round, step)
    const label = s.kind === 'tool' ? toolLabel(s.name) + ' · ' + s.name : s.name
    const fields = s.kind === 'model' && s.result ? [s.result] : [s.input, s.result]
    const preview = fields.filter(v => v != null).map(pretty).join(' → ').replace(/\s+/g, ' ')
    return { s, index, step, label, preview }
  })
})
const filtered = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  return rows.value.filter(({ s, label, preview }) => within(s, start.value, until.value)
    && (!query || [label, kinds[s.kind].name, states[s.status], preview, s.source].join(' ').toLowerCase().includes(query)))
})
const current = computed(() => rows.value[selected.value ?? -1])
const event = computed(() => current.value?.s)
const time = computed(() => {
  if (!event.value) return ''
  if (!Number.isFinite(props.trace.started)) return '+' + formatMs(event.value.start)
  const date = new Date(props.trace.started + event.value.start)
  return date.toLocaleString('sv-SE') + '.' + String(date.getMilliseconds()).padStart(3, '0')
})
const blocks = computed(() => {
  const s = event.value
  if (!s) return []
  const result: [string, unknown][] = []
  if (s.kind === 'user' || s.kind === 'context') {
    if (s.result != null) result.push(['预览', pretty(s.result).slice(0, 500)])
    if (s.source && s.kind === 'user') result.push(['来源', s.source])
  }
  if (s.input !== undefined) result.push(['参数', s.input])
  if (s.result !== undefined) result.push([s.kind === 'user' || s.kind === 'context' ? '原始内容' : '结果', s.result])
  if (s.schema != null) result.push(['Schema', s.schema])
  if (s.usage != null) result.push(['用量', s.usage])
  return result
})
const tabs = computed(() => ['概述', ...blocks.value.map(([name]) => name), '计时'])
watch(filtered, items => {
  if (!items.some(row => row.index === selected.value)) selected.value = undefined
})
watch(selected, () => { tab.value = '概述' })
function reset() { start.value = 0; end.value = undefined }
async function select(index: number, scroll = false) {
  selected.value = index
  if (!scroll) return
  await nextTick()
  list.value?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
}
type Drag = 'new' | 'move' | 'start' | 'end'
let drag: { type: Drag, at: number, start: number, end: number, target?: number, moved: boolean } | undefined
function position(e: PointerEvent) {
  const box = plot.value!.getBoundingClientRect()
  return Math.round(Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * duration.value)
}
function down(e: PointerEvent) {
  if (e.button !== 0) return
  const el = e.target as HTMLElement
  plot.value!.setPointerCapture(e.pointerId)
  const at = position(e)
  drag = { type: el.dataset.handle as Drag || (ranged.value && at >= start.value && at <= until.value ? 'move' : 'new'),
    at, start: start.value, end: until.value, target: el.dataset.span ? Number(el.dataset.span) : undefined, moved: false }
}
function move(e: PointerEvent) {
  if (!drag) return
  const at = position(e)
  const delta = at - drag.at
  if (!drag.moved && Math.abs(delta) < duration.value * 0.003) return
  drag.moved = true
  if (drag.type === 'new') {
    start.value = Math.min(at, drag.at)
    end.value = Math.max(at, drag.at)
  } else if (drag.type === 'move') {
    const dx = Math.max(-drag.start, Math.min(delta, duration.value - drag.end))
    start.value = drag.start + dx
    end.value = drag.end + dx
  } else adjust(drag.type, at)
}
function adjust(which: string, at: number) {
  if (which === 'start') start.value = Math.max(0, Math.min(at, until.value - 1))
  else end.value = Math.min(duration.value, Math.max(at, start.value + 1))
}
function up() {
  if (drag && !drag.moved && drag.target != null) {
    if (!filtered.value.some(r => r.index === drag!.target)) { reset(); keyword.value = '' }
    void select(drag.target, true)
  }
  drag = undefined
}
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col overflow-hidden text-xs" aria-label="轨迹时间轴">
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 text-muted-foreground tabular-nums">
      <span class="flex items-center gap-1.5"><Clock3Icon class="size-3.5" />{{ formatMs(duration) }}</span>
      <span>{{ rows.at(-1)?.s.round ?? 0 }} 轮</span>
      <span>{{ rows.filter(r => r.s.kind === 'model').length }} 次模型调用</span>
      <span>{{ rows.filter(r => r.s.kind === 'tool').length }} 次工具调用</span>
      <label class="ml-auto flex h-8 items-center gap-2 rounded-md border bg-background px-2 focus-within:ring-1 focus-within:ring-ring">
        <SearchIcon class="size-3.5" />
        <input v-model="keyword" type="search" aria-label="搜索轨迹" placeholder="搜索轨迹" class="w-36 bg-transparent text-foreground outline-none">
      </label>
    </div>
    <div class="border-b bg-muted/15 px-4 pt-4 pb-2.5">
      <div class="flex gap-3">
        <div class="grid grid-rows-3 text-[11px] leading-5 text-muted-foreground">
          <span>输入</span><span>模型</span><span>工具</span>
        </div>
        <div ref="plot" data-trace-plot class="relative h-[60px] min-w-0 flex-1 touch-none cursor-crosshair select-none"
          @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="drag = undefined" @dblclick="reset">
          <div class="pointer-events-none absolute inset-0 grid grid-cols-4 border-r">
            <span v-for="i in 4" :key="i" class="border-l border-dashed" />
          </div>
          <span v-for="i in 3" :key="i" class="pointer-events-none absolute h-3 w-full rounded-sm bg-muted" :style="{ top: (i - 1) * 20 + 4 + 'px' }" />
          <span v-for="{s,index,label} in rows" :key="index" :data-span="index" :title="label + ' · ' + formatMs(elapsed(s))"
            class="absolute h-3 min-w-[3px] cursor-pointer rounded-[2px] border-r border-background/70 hover:brightness-110"
            :class="[selected === index && 'z-10 ring-2 ring-blue-500 ring-offset-1 ring-offset-background',
              !within(s, start, until) && 'opacity-20', s.status === 'running' && 'animate-pulse']"
            :style="{ top: kinds[s.kind].lane * 20 + 4 + 'px', left: 'min(calc(100% - 3px), ' + left(s.start) + ')',
              width: left(elapsed(s)), background: color(s) }" />
          <div v-if="ranged" class="pointer-events-none absolute inset-y-0 bg-blue-500/10"
            :style="{ left: left(start), width: left(until - start) }" />
          <div v-for="handle in ['start','end']" :key="handle" role="slider" tabindex="0"
            :aria-label="handle === 'start' ? '时间段起点' : '时间段终点'" :data-handle="handle"
            :aria-valuenow="handle === 'start' ? start : until" :aria-valuemax="duration" :aria-valuemin="0"
            class="absolute inset-y-0 z-20 flex w-2 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-sm bg-blue-500/15 focus-visible:ring-2 focus-visible:ring-ring"
            :style="{ left: left(handle === 'start' ? start : until) }"
            @keydown.left.prevent="adjust(handle, (handle === 'start' ? start : until) - Math.max(1, Math.round(duration / 100)))"
            @keydown.right.prevent="adjust(handle, (handle === 'start' ? start : until) + Math.max(1, Math.round(duration / 100)))">
            <span class="pointer-events-none h-full w-0.5 rounded bg-blue-500" />
          </div>
        </div>
      </div>
      <div class="mt-1 ml-9 flex justify-between text-[10px] text-muted-foreground tabular-nums" aria-hidden="true">
        <span v-for="n in 5" :key="n">{{ formatMs(duration * (n - 1) / 4) }}</span>
      </div>
      <div class="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground tabular-nums">
        <span class="font-medium text-foreground">{{ filtered.length }} / {{ rows.length }} 条轨迹</span>
        <span v-if="ranged">{{ formatMs(start) }} – {{ formatMs(until) }}</span>
        <span v-else>拖选时间段，点击轨迹查看详情</span>
        <button type="button" class="ml-auto hover:text-foreground disabled:opacity-40" :disabled="!ranged" @click="reset">全部时间</button>
      </div>
    </div>
    <div class="@container relative flex min-h-0 flex-1">
      <div ref="list" class="min-w-0 flex-1 overflow-y-auto overscroll-contain py-1">
        <button v-for="{s,index,label,preview} in filtered" :key="index" type="button" :aria-pressed="selected === index"
          class="flex w-full items-center gap-2 border-l-2 border-transparent px-3 py-2.5 text-left hover:bg-muted/60 aria-pressed:border-blue-500 aria-pressed:bg-muted"
          data-trace-row @click="select(index)">
          <component :is="kinds[s.kind].icon" class="size-4 shrink-0" :style="{ color: color(s) }" />
          <span class="max-w-[50%] shrink-0 truncate font-medium" data-i18n-skip>{{ label }}</span>
          <span class="min-w-0 flex-1 truncate text-muted-foreground" data-i18n-skip>{{ preview }}</span>
          <span v-if="s.status !== 'done'" :style="{ color: color(s) }">{{ states[s.status] }}</span>
          <span class="shrink-0 text-[11px] text-muted-foreground tabular-nums">{{ formatMs(elapsed(s)) }}</span>
        </button>
        <div v-if="!filtered.length" class="flex flex-col items-center gap-2 py-14 text-muted-foreground">
          <ActivityIcon class="size-5" />没有匹配的轨迹
          <Button size="sm" variant="outline" @click="reset(); keyword = ''">清除筛选</Button>
        </div>
      </div>
      <aside v-if="current && event" class="flex min-h-0 flex-col border-l bg-background @max-2xl:absolute @max-2xl:inset-0 @2xl:w-[43%]" aria-label="轨迹详情">
        <header class="flex items-center gap-3 border-b px-3 py-2">
          <span class="font-medium" :style="{ color: color(event) }">{{ kinds[event.kind].name }}</span>
          <span class="text-muted-foreground">第 {{ event.round }} 轮 · 第 {{ current.step }} 步</span>
          <Button variant="ghost" size="icon-xs" aria-label="关闭轨迹详情" class="ml-auto" @click="selected = undefined"><XIcon /></Button>
        </header>
        <div class="flex shrink-0 gap-4 overflow-x-auto border-b px-3">
          <button v-for="item in tabs" :key="item" type="button" class="shrink-0 border-b-2 py-2.5"
            :class="tab === item ? 'border-blue-500 text-blue-500' : 'border-transparent text-muted-foreground hover:text-foreground'"
            @click="tab = item">{{ item }}</button>
        </div>
        <div :key="current.index + tab" class="min-h-0 flex-1 space-y-4 overflow-auto p-3">
          <dl v-if="tab === '概述' || tab === '计时'" class="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2.5 break-all [&>dt]:text-muted-foreground">
            <dt>名称</dt><dd data-i18n-skip>{{ current.label }}</dd>
            <dt>状态</dt><dd>{{ states[event.status] }}</dd>
            <template v-if="event.source"><dt>来源</dt><dd data-i18n-skip>{{ event.source }}</dd></template>
            <dt>开始时间</dt><dd>{{ time }}</dd>
            <dt>时长</dt><dd>{{ elapsed(event) }} ms</dd>
            <template v-if="tab === '计时'"><dt>相对起点</dt><dd>+{{ event.start }} ms</dd><dt>相对终点</dt><dd>{{ event.end == null ? '进行中' : '+' + event.end + ' ms' }}</dd></template>
          </dl>
          <template v-for="[label,value] in blocks" :key="label">
            <CodeBlock v-if="tab === label || (tab === '概述' && label !== '原始内容' && label !== '来源')" size="sm">
              <CodeBlockHeader>
                <CodeBlockTitle>{{ label }}</CodeBlockTitle>
                <CodeBlockActions><CodeBlockCopyButton :value="pretty(value)" /></CodeBlockActions>
              </CodeBlockHeader>
              <CodeBlockContent wrap data-i18n-skip :class="tab === '概述' && 'max-h-48 overflow-y-auto'">{{ pretty(value) }}</CodeBlockContent>
            </CodeBlock>
          </template>
        </div>
      </aside>
    </div>
  </section>
</template>
