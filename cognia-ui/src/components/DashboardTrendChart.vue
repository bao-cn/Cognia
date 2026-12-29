<script setup lang="ts">
import { computed, useId } from 'vue'
import { VisArea, VisAxis, VisLine, VisXYContainer } from '@unovis/vue'
import type { ChartConfig } from '@/components/ui/chart'
import {
  ChartContainer,
  ChartCrosshair,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  componentToString,
} from '@/components/ui/chart'

interface TrendPoint {
  date: string
  qa: number
  retrieval: number
  llm: number
}

interface SeriesConfig {
  key: keyof Omit<TrendPoint, 'date'>
  label: string
  color?: string
}

const uid = useId().replace(/:/g, '')

const props = withDefaults(defineProps<{
  data: TrendPoint[]
  series?: SeriesConfig[]
  monthly?: boolean
  height?: number
}>(), {
  series: () => [
    { key: 'qa', label: '问答请求' },
    { key: 'retrieval', label: '检索请求' },
    { key: 'llm', label: 'LLM 生成' },
  ],
  height: 240,
})

const palette = [
  'var(--primary)',
  'color-mix(in oklab, var(--primary) 62%, transparent)',
  'color-mix(in oklab, var(--primary) 34%, transparent)',
]

const colors = computed(() => props.series.map((item, index) => item.color ?? palette[index % palette.length]))

const chartConfig = computed<ChartConfig>(() => {
  const config: ChartConfig = {}
  props.series.forEach((item, index) => {
    config[item.key] = { label: item.label, color: colors.value[index] }
  })
  return config
})

const chartData = computed(() => props.data.map(item => ({
  ...item,
  dateValue: new Date(`${item.date}T00:00:00`),
})))

const yDomain = computed<[number, number]>(() => {
  const max = Math.max(1, ...props.data.map(item => {
    return props.series.reduce((sum, series) => sum + Number(item[series.key] ?? 0), 0)
  }))
  return [0, Math.max(4, Math.ceil(max * 1.15))]
})

const areaYAccessors = computed(() =>
  props.series.map(item => (d: any) => Number(d[item.key] ?? 0))
)

const lineYAccessors = computed(() => {
  return props.series.map((_, index) => {
    return (d: any) => {
      let sum = 0
      for (let i = 0; i <= index; i++) {
        sum += Number(d[props.series[i].key] ?? 0)
      }
      return sum
    }
  })
})

const svgDefs = computed(() => props.series.map((item, index) => `
  <linearGradient id="fill-${uid}-${item.key}" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="${colors.value[index]}" stop-opacity="0.55" />
    <stop offset="100%" stop-color="${colors.value[index]}" stop-opacity="0.02" />
  </linearGradient>
`).join(''))

const areaColors = computed(() => props.series.map(item => `url(#fill-${uid}-${item.key})`))
const lineColors = computed(() => colors.value)
const x = (d: any) => d.dateValue

const ticks = computed(() => {
  const rows = chartData.value
  const count = Math.min(rows.length, 6)
  return Array.from({ length: count }, (_, i) =>
    rows[Math.round(i * (rows.length - 1) / Math.max(count - 1, 1))].dateValue.getTime())
})

function formatDate(value: number | Date) {
  const date = new Date(value)
  if (props.monthly) return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit' })
  return date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', year: props.data.length > 90 ? '2-digit' : undefined })
}
</script>

<template>
  <ChartContainer :config="chartConfig" class="w-full" :cursor="true" :style="{ height: `${height}px` }">
    <VisXYContainer :data="chartData" :svg-defs="svgDefs" :margin="{ left: 4, right: 28, top: 12, bottom: 0 }"
      :y-domain="yDomain">
      <VisArea :x="x" :y="areaYAccessors" :color="areaColors" :opacity="1" />
      <VisLine :x="x" :y="lineYAccessors" :color="lineColors" :line-width="1.5" />
      <VisAxis type="x" :x="x" :tick-line="false" :domain-line="false" :grid-line="false" :tick-values="ticks"
        :tick-format="formatDate" />
      <VisAxis type="y" :num-ticks="4" :tick-line="false" :domain-line="false"
        :tick-format="(value: number) => Math.round(value).toString()" />
      <ChartTooltip />
      <ChartCrosshair :template="componentToString(chartConfig, ChartTooltipContent, {
        labelFormatter: formatDate,
      })" :color="lineColors" />
    </VisXYContainer>
    <ChartLegendContent />
  </ChartContainer>
</template>
