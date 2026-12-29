<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { IconChevronLeft, IconChevronRight, IconSearch } from '@tabler/icons-vue'
import { dashboardApi, type DashboardView, type OperationLog, type RequestLog, type RequestStage, type Usage } from '@/api/dashboard'
import { useUserStore } from '@/stores/user'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'

const props = defineProps<{ view: DashboardView; model?: string; errorType?: string; initialFilter?: string; search?: string }>()
const emit = defineEmits<{ close: [] }>()
const user = useUserStore()
const view = ref(props.view)
const model = ref(props.model)
const keyword = ref(props.search ?? '')
const query = ref(keyword.value)
const filter = ref(props.initialFilter ?? (props.errorType ? 'FAILED' : 'ALL'))
const group = ref<'USER' | 'MODEL'>(props.view === 'tokens' ? 'USER' : 'MODEL')
const order = ref(props.view === 'tokens' ? 'TOKENS' : 'REQUESTS')
const page = ref(1)
const total = ref(0)
const pages = ref(0)
const usage = ref<Usage[]>([])
const requests = ref<RequestLog[]>([])
const events = ref<OperationLog[]>([])
const loading = ref(false)
const error = ref('')
const selected = ref<RequestLog>()
const stages = ref<RequestStage[]>([])
const stageError = ref('')
const stageLoading = ref(false)
const titles = { tokens: 'Token 消耗', models: '模型调用', requests: '问答请求日志', jobs: '文档任务', embedding: 'Embedding 调用记录', tasks: '计划任务执行历史' }
const notes = {
  tokens: '问答输入与输出之和，含估算值。查询向量的估算用量单列，不计入合计。',
  models: '按模型配置统计问答请求。一次问答可能有多轮生成，失败数按问答请求计算。',
  requests: '按问答记录排查，失败可能发生在检索、生成或其他阶段。点击记录展开详情。',
  jobs: '未解决仅统计文档仍存在且没有后续任务的死信。耗时包含退避等待。',
  embedding: '一次文本向量化操作计一条，可能包含多批 HTTP 请求。按记录时间倒序排列。',
  tasks: '根据系统审计记录展示执行时间、结果与耗时。没有执行记录的任务请查看总览。',
}
const statusLabels: Record<string, string> = {
  ALL: '全部状态', SUCCESS: '成功', FAILED: '失败', TRUNCATED: '中止', SLOWEST: '成功请求按耗时降序',
  EMPTY: '检索为空', REFUSED: '拒答', ACTIVE: '等待和运行中', QUEUED: '等待中', RUNNING: '运行中',
  UNRESOLVED: '未解决', DEAD: '历史死信', CANCELLED: '已取消', SUCCEEDED: '已完成',
}
const filters = computed(() => {
  if (view.value === 'requests') return ['ALL', 'FAILED', 'SUCCESS', 'TRUNCATED', 'SLOWEST', 'EMPTY', 'REFUSED']
  if (view.value === 'jobs') return ['ALL', 'ACTIVE', 'UNRESOLVED', 'QUEUED', 'RUNNING', 'DEAD', 'CANCELLED', 'SUCCEEDED']
  return ['ALL', 'SUCCESS', 'FAILED']
})
const placeholder = computed(() => ({
  tokens: group.value === 'USER' ? '搜索用户名或昵称' : '搜索模型名称', models: '搜索模型名称',
  requests: '搜索模型、错误码、记录或链路 ID', jobs: '搜索任务 ID、文档 ID 或阶段',
  embedding: '搜索模型或记录 ID', tasks: '搜索计划任务名称',
})[view.value])
const isUsage = computed(() => view.value === 'tokens' || view.value === 'models')
const canTrace = computed(() => user.hasPermission('trace:read') || user.hasPermission('settings:read'))
const num = (n: number) => n.toLocaleString('zh-CN')
const failed = (status: string) => status === 'FAILED' || status === 'DEAD'
const codeLabel = (code?: string) => code?.replace('HTTP_', 'HTTP ').replace('APP_', '应用 ') || '未记录'
const modelId = (key: string) => key.split('/')[0]
let serial = 0
let stageSerial = 0
let previous: { page: number; keyword: string } | undefined

function search() {
  if (query.value === keyword.value.trim() && page.value === 1) void load()
  query.value = keyword.value.trim()
  page.value = 1
}
function changeGroup(value: 'USER' | 'MODEL') {
  group.value = value
  keyword.value = query.value = ''
  page.value = 1
}
function showModel(row: Usage, failures: boolean) {
  previous = { page: page.value, keyword: query.value }
  model.value = row.key
  view.value = 'requests'
  filter.value = failures ? 'FAILED' : 'ALL'
  keyword.value = query.value = ''
  page.value = 1
}
function back() {
  if (!previous) return
  view.value = props.view
  model.value = undefined
  page.value = previous.page
  keyword.value = query.value = previous.keyword
  previous = undefined
}
async function load() {
  const id = ++serial
  ++stageSerial
  selected.value = undefined
  loading.value = true
  error.value = ''
  const paging = { keyword: query.value, page: page.value, size: 10 }
  try {
    const current = view.value
    const result = current === 'tokens' || current === 'models'
      ? await dashboardApi.usage({ ...paging, group: group.value, order: order.value })
      : current === 'requests'
        ? await dashboardApi.requests({ ...paging, filter: filter.value, model: model.value, error: props.errorType })
        : await dashboardApi.events(current, { ...paging, status: filter.value === 'ALL' ? undefined : filter.value })
    if (id !== serial) return
    total.value = result.total
    pages.value = result.pages
    if (result.pages > 0 && page.value > result.pages) {
      page.value = result.pages
      return
    }
    if (isUsage.value) usage.value = result.records as Usage[]
    else if (current === 'requests') requests.value = result.records as RequestLog[]
    else events.value = result.records as OperationLog[]
  } catch (e) {
    if (id === serial) error.value = e instanceof Error ? e.message : '加载失败'
  } finally {
    if (id === serial) loading.value = false
  }
}
async function expand(row: RequestLog) {
  const id = ++stageSerial
  selected.value = selected.value?.id === row.id ? undefined : row
  stages.value = []
  stageError.value = ''
  stageLoading.value = false
  if (!selected.value || !canTrace.value || !row.traceId) return
  stageLoading.value = true
  try {
    const result = await dashboardApi.stages(row.traceId)
    if (id === stageSerial) stages.value = result
  } catch (e) {
    if (id === stageSerial) stageError.value = e instanceof Error ? e.message : '链路加载失败'
  } finally {
    if (id === stageSerial) stageLoading.value = false
  }
}
watch([view, query, group, page, filter, order, model], load, { immediate: true })
</script>

<template>
  <Dialog open @update:open="value => !value && emit('close')">
    <DialogContent class="flex max-h-[90dvh] min-w-0 flex-col overflow-y-auto p-4 sm:max-w-5xl sm:p-6">
      <DialogHeader class="min-w-0 pr-6">
        <DialogTitle class="flex flex-wrap items-center gap-2">
          <Button v-if="previous" variant="outline" size="xs" @click="back"><IconChevronLeft />返回</Button>
          {{ titles[view] }}
          <Badge v-if="model" class="max-w-full truncate" variant="secondary">{{ model.slice(model.indexOf('/') + 1) }} · #{{ modelId(model) }}</Badge>
          <Badge v-if="errorType" variant="destructive">{{ errorType }}</Badge>
        </DialogTitle>
        <DialogDescription>{{ notes[view] }}</DialogDescription>
      </DialogHeader>
      <div class="flex flex-wrap items-center gap-2">
        <template v-if="view === 'tokens'">
          <Button size="sm" :variant="group === 'USER' ? 'default' : 'outline'" @click="changeGroup('USER')">按用户</Button>
          <Button size="sm" :variant="group === 'MODEL' ? 'default' : 'outline'" @click="changeGroup('MODEL')">按模型</Button>
        </template>
        <select v-if="isUsage" v-model="order" aria-label="排序" class="h-8 rounded-md border bg-background px-2 text-sm" @change="page = 1">
          <option value="TOKENS">Token 从高到低</option><option value="REQUESTS">请求数从高到低</option><option value="ERRORS">失败数从高到低</option>
        </select>
        <select v-else-if="!errorType" v-model="filter" aria-label="筛选状态" class="h-8 rounded-md border bg-background px-2 text-sm" @change="page = 1">
          <option v-for="item in filters" :key="item" :value="item">{{ statusLabels[item] }}</option>
        </select>
        <form class="ml-auto flex w-full items-center gap-2 sm:w-auto" @submit.prevent="search">
          <Input v-model="keyword" type="search" class="h-8 min-w-0 sm:w-64" maxlength="160" :placeholder="placeholder" :aria-label="placeholder" />
          <Button type="submit" size="sm" variant="outline"><IconSearch />搜索</Button>
        </form>
      </div>
      <div v-if="loading" class="grid h-56 place-items-center"><Spinner /></div>
      <div v-else-if="error" role="alert" class="py-12 text-center text-sm text-destructive">{{ error }} <Button variant="outline" size="sm" @click="load">重试</Button></div>
      <div v-else-if="!total" class="py-16 text-center text-sm text-muted-foreground">暂无匹配记录</div>
      <div v-else class="min-h-36 overflow-auto rounded-lg border">
        <table v-if="isUsage" class="w-full text-right">
          <thead><tr><th class="text-left">{{ group === 'USER' ? '用户' : '模型' }}</th><th>问答请求</th><th>失败</th>
            <th v-if="view === 'models'">生成轮次</th><th>输入</th><th>输出</th><th>Token 合计</th>
            <th>{{ view === 'models' ? '平均耗时' : '查询向量估算' }}</th></tr></thead>
          <tbody><tr v-for="row in usage" :key="row.key">
            <td class="text-left">
              <button v-if="group === 'MODEL'" class="font-medium text-primary hover:underline" @click="showModel(row, false)">{{ row.name }}</button>
              <span v-else>{{ row.name }}</span>
              <div v-if="row.key !== '?'" class="text-xs text-muted-foreground">#{{ modelId(row.key) }}</div>
            </td>
            <td>{{ num(row.requests) }}</td>
            <td><button v-if="group === 'MODEL' && row.errors" class="text-destructive underline" @click="showModel(row, true)">{{ num(row.errors) }}</button><span v-else>{{ num(row.errors) }}</span></td>
            <td v-if="view === 'models'">{{ num(row.calls) }}</td><td>{{ num(row.inputTokens) }}</td><td>{{ num(row.outputTokens) }}</td>
            <td class="font-semibold">{{ num(row.inputTokens + row.outputTokens) }}</td>
            <td>{{ view === 'models' ? num(row.avgDurationMs) + ' ms' : num(row.embeddingTokens) }}</td>
          </tr></tbody>
        </table>
        <table v-else-if="view === 'requests'" class="w-full text-left">
          <thead><tr><th>时间</th><th>模型</th><th>状态</th><th>错误类型</th><th>错误码</th><th>耗时</th><th>日志</th></tr></thead>
          <tbody><template v-for="row in requests" :key="row.id">
            <tr class="cursor-pointer hover:bg-muted/40" @click="expand(row)">
              <td>{{ row.time }}</td><td>{{ row.modelName }}</td>
              <td><Badge :variant="failed(row.status) ? 'destructive' : 'secondary'">{{ statusLabels[row.status] || row.status }}</Badge></td>
              <td>{{ row.errorType || '—' }}</td><td>{{ failed(row.status) ? codeLabel(row.errorCode) : '—' }}</td><td>{{ num(row.durationMs) }} ms</td>
              <td><Button size="xs" variant="outline" :aria-expanded="selected?.id === row.id">{{ selected?.id === row.id ? '收起' : '详情' }}</Button></td>
            </tr>
            <tr v-if="selected?.id === row.id" class="bg-muted/30"><td colspan="7">
              <div class="flex flex-wrap gap-x-5 gap-y-2 whitespace-normal text-xs">
                <span>记录 #{{ row.id }}</span><span>生成 {{ row.rounds }} 轮</span><span>输入 / 输出 {{ num(row.inputTokens) }} / {{ num(row.outputTokens) }}</span>
                <span>{{ row.retrievalUsed ? (row.retrievalHit ? '非空召回' : '检索为空') : '未执行在线检索' }} · {{ row.retrievalMs }} ms</span>
                <span>重排 {{ row.rerankMs }} ms</span>
              </div>
              <div class="mt-2 select-text font-mono text-xs text-muted-foreground">Trace ID · {{ row.traceId || '未记录' }}</div>
              <div v-if="stageLoading" class="mt-2"><Spinner /></div>
              <div v-else-if="stageError" class="mt-2 text-xs text-destructive">{{ stageError }}</div>
              <div v-else-if="stages.length" class="mt-2 flex flex-wrap gap-2">
                <Badge v-for="(stage, i) in stages" :key="i" :variant="failed(stage.status) ? 'destructive' : 'outline'">{{ stage.name }} · {{ stage.status }} · {{ stage.durationMs }} ms</Badge>
              </div>
            </td></tr>
          </template></tbody>
        </table>
        <table v-else class="w-full text-left">
          <thead><tr><th>{{ view === 'jobs' ? '创建时间' : '记录时间' }}</th><th>ID</th><th>{{ view === 'embedding' ? '模型' : '任务' }}</th><th>状态</th><th>说明</th><th>耗时</th></tr></thead>
          <tbody><tr v-for="event in events" :key="event.id">
            <td>{{ event.time }}</td><td>{{ event.id }}</td><td>{{ event.subject }}</td>
            <td><Badge :variant="failed(event.status) ? 'destructive' : 'secondary'">{{ statusLabels[event.status] || event.status }}</Badge></td>
            <td>{{ event.detail }}</td><td>{{ event.durationMs == null ? '—' : num(event.durationMs) + ' ms' }}</td>
          </tr></tbody>
        </table>
      </div>
      <div v-if="!loading && !error && total" class="flex items-center justify-between text-xs text-muted-foreground">
        <span>共 {{ num(total) }} 条</span>
        <div class="flex items-center gap-3">
          <Button size="sm" variant="outline" :disabled="page <= 1" @click="page--"><IconChevronLeft />上一页</Button>
          {{ page }} / {{ pages }}
          <Button size="sm" variant="outline" :disabled="page >= pages" @click="page++">下一页<IconChevronRight /></Button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
table { font-size: 0.875rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
th, td { padding: 0.625rem 0.75rem; }
th { position: sticky; top: 0; background: var(--muted); font-size: 0.75rem; font-weight: 500; color: var(--muted-foreground); }
tbody tr { border-top: 1px solid var(--border); }
</style>
