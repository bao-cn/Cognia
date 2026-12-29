<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { dashboardApi } from '@/api/dashboard'
import type { DashboardTrend } from '@/types/api'
import DashboardTrendChart from './DashboardTrendChart.vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'

const props = defineProps<{ today: string }>()
const emit = defineEmits<{ close: [] }>()
const periods = ['近 7 天', '近 14 天', '近 1 个月', '近 1 年']
const selected = ref(1)
const start = ref('')
const end = ref('')
const loading = ref(false)
const error = ref('')
const rows = ref<DashboardTrend[]>([])
const monthly = ref(false)
let serial = 0
const series = computed(() => {
  if (!monthly.value) return rows.value
  const groups = new Map<string, DashboardTrend>()
  for (const row of rows.value) {
    const date = row.date.slice(0, 7) + '-01'
    const bucket = groups.get(date) ?? { date, qa: 0, retrieval: 0, llm: 0 }
    bucket.qa += row.qa
    bucket.retrieval += row.retrieval
    bucket.llm += row.llm
    groups.set(date, bucket)
  }
  return Array.from(groups.values())
})
const totals = computed(() => rows.value.reduce((sum, row) => ({
  qa: sum.qa + row.qa, retrieval: sum.retrieval + row.retrieval, llm: sum.llm + row.llm,
}), { qa: 0, retrieval: 0, llm: 0 }))

function choose(index: number) {
  const date = new Date(props.today + 'T00:00:00Z')
  if (index < 2) date.setUTCDate(date.getUTCDate() - (index === 0 ? 6 : 13))
  else {
    const day = date.getUTCDate()
    date.setUTCDate(1)
    date.setUTCMonth(date.getUTCMonth() - (index === 2 ? 1 : 12))
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
    date.setUTCDate(Math.min(day, last) + 1)
  }
  start.value = date.toISOString().slice(0, 10)
  end.value = props.today
  void load(index)
}

async function load(index = -1) {
  const current = ++serial
  selected.value = index
  rows.value = []
  loading.value = false
  const span = Date.parse(end.value) - Date.parse(start.value)
  if (!Number.isFinite(span) || span < 0 || span >= 366 * 86400000 || end.value > props.today) {
    error.value = '请选择不晚于今天的有效区间，最多 366 天'
    return
  }
  error.value = ''
  loading.value = true
  try {
    const result = await dashboardApi.trends(start.value, end.value)
    if (current === serial) {
      rows.value = result
      monthly.value = result.length > 90
    }
  } catch (e) {
    if (current === serial) error.value = e instanceof Error ? e.message : '加载失败'
  } finally {
    if (current === serial) loading.value = false
  }
}
onMounted(() => choose(1))
</script>

<template>
  <Dialog open @update:open="value => !value && emit('close')">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
      <DialogHeader>
        <DialogTitle>请求趋势</DialogTitle>
        <DialogDescription>按服务端日期统计，含起止两天。图中各层分别表示问答、检索和生成次数，表格列出各项实际值。</DialogDescription>
      </DialogHeader>
      <form class="flex flex-wrap items-center gap-2" @submit.prevent="load()">
        <Button v-for="(period, i) in periods" :key="period" type="button" size="sm"
          :variant="selected === i ? 'default' : 'outline'" @click="choose(i)">{{ period }}</Button>
        <Input v-model="start" type="date" aria-label="开始日期" class="h-8 w-36" :max="today" required @input="selected = -1" />
        <span class="text-muted-foreground">至</span>
        <Input v-model="end" type="date" aria-label="结束日期" class="h-8 w-36" :max="today" required @input="selected = -1" />
        <Button size="sm" type="submit">查询</Button>
      </form>
      <div v-if="loading" class="grid h-48 place-items-center"><Spinner /></div>
      <p v-else-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <template v-else-if="rows.length">
        <div class="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span>{{ rows[0].date }} — {{ rows[rows.length - 1].date }}</span>
          <span class="font-medium text-foreground">问答 {{ totals.qa.toLocaleString() }} · 检索 {{ totals.retrieval.toLocaleString() }} · 生成 {{ totals.llm.toLocaleString() }}</span>
          <Button size="xs" variant="outline" class="ml-auto" @click="monthly = !monthly">{{ monthly ? '按日查看' : '按月查看' }}</Button>
        </div>
        <DashboardTrendChart v-if="series.length > 1 && totals.qa" :key="String(monthly)" :monthly="monthly" :data="series" :height="210" />
        <p v-if="!totals.qa" class="text-sm text-muted-foreground">所选区间暂无问答请求</p>
        <div class="max-h-52 overflow-auto rounded-lg border">
          <table class="w-full text-right text-sm tabular-nums">
            <thead class="sticky top-0 bg-muted text-xs"><tr><th class="p-2 text-left">{{ monthly ? '月份' : '日期' }}</th><th class="p-2">问答</th><th class="p-2">检索</th><th class="p-2">LLM 生成</th></tr></thead>
            <tbody><tr v-for="row in [...series].reverse()" :key="row.date" class="border-t">
              <td class="p-2 text-left">{{ monthly ? row.date.slice(0, 7) : row.date }}</td>
              <td class="p-2">{{ row.qa }}</td><td class="p-2">{{ row.retrieval }}</td><td class="p-2">{{ row.llm }}</td>
            </tr></tbody>
          </table>
        </div>
      </template>
    </DialogContent>
  </Dialog>
</template>
