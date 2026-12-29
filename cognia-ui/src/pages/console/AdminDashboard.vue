<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { dashboardApi } from '@/api'
import { useUserStore } from '@/stores/user'
import type { DashboardView } from '@/api/dashboard'
import DashboardDetailsDialog from '@/components/DashboardDetailsDialog.vue'
import DashboardTrendDialog from '@/components/DashboardTrendDialog.vue'
import type { AdminDashboard } from '@/types/api'
import DashboardTrendChart from '@/components/DashboardTrendChart.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  IconActivity, IconAlertTriangle, IconBooks, IconChartBar, IconDatabase,
  IconFileText, IconRefresh, IconServer, IconUsers,
} from '@tabler/icons-vue'

const user = useUserStore()
const showTrend = ref(false)
const details = ref<{ view: DashboardView; model?: string; initialFilter?: string; errorType?: string; search?: string }>()
const canInspectJobs = computed(() => user.hasPermission('ingestion:read') || user.hasPermission('settings:read'))
const canInspectTasks = computed(() => user.hasPermission('audit:read') || user.hasPermission('settings:read'))
const data = ref<AdminDashboard | null>(null)
const loading = ref(true)
const error = ref('')

const o = computed(() => data.value?.overview)
const ops = computed(() => data.value?.ops)
const supportsDetails = computed(() => ops.value?.queueRunning != null)

function pct(value?: number) { return `${(value ?? 0).toFixed(1)}%` }
function num(value?: number) { return (value ?? 0).toLocaleString('zh-CN') }
function bytes(value?: number) {
  const n = value ?? 0
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}
function ms(value?: number) { return value ? `${num(value)} ms` : '-' }

async function load() {
  loading.value = true
  error.value = ''
  try {
    data.value = await dashboardApi.overview()
  } catch (e: any) {
    error.value = e?.message || '加载看板失败'
    toast.error(error.value)
  } finally {
    loading.value = false
  }
}

const maxFile = computed(() => Math.max(1, ...(data.value?.fileTypes ?? []).map(t => t.count)))

onMounted(load)
</script>

<template>
  <div class="flex flex-col gap-4 p-4 md:p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex flex-col gap-1">
        <h1 class="flex items-center gap-2 text-xl font-semibold">
          <IconChartBar class="size-5 text-muted-foreground" />运营看板
        </h1>
        <p class="text-sm text-muted-foreground">系统全局状态、问答质量与底层运维指标</p>
      </div>
      <div class="flex items-center gap-2">
        <Badge v-if="data" variant="outline" class="h-8 px-3">更新于 {{ data.generatedAt }}</Badge>
        <Button variant="outline" size="sm" :disabled="loading" @click="load">
          <IconRefresh class="mr-1 size-4" />刷新
        </Button>
      </div>
    </div>

    <Alert v-if="error" variant="destructive"><AlertDescription>{{ error }}</AlertDescription></Alert>
    <Alert v-if="ops?.warnings?.length" variant="destructive">
      <IconAlertTriangle class="size-4" />
      <AlertDescription>{{ ops.warnings.join('；') }}</AlertDescription>
    </Alert>

    <div v-if="loading && !data" class="flex h-64 items-center justify-center rounded-xl border">
      <Spinner class="size-6" />
    </div>

    <template v-else-if="o">
      <Alert v-if="!supportsDetails"><AlertDescription>当前后端尚未提供新版运维明细，升级后可查看。</AlertDescription></Alert>
      <DashboardTrendDialog v-if="showTrend && data?.trends.length" :today="data.trends[data.trends.length - 1].date" @close="showTrend = false" />
      <DashboardDetailsDialog v-if="details" v-bind="details" @close="details = undefined" />
      <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <section class="rounded-xl border bg-card p-4">
          <div class="flex items-center justify-between text-xs text-muted-foreground"><span>用户总数</span><RouterLink v-if="user.hasPermission('user:read')" class="text-primary hover:underline" :to="{ name: 'ConsoleUser' }">用户管理</RouterLink><IconUsers v-else class="size-4" /></div>
          <div class="mt-2 text-2xl font-semibold">{{ num(o.totalUsers) }}</div>
          <div class="mt-2 flex gap-3 text-xs text-muted-foreground">
            <span class="text-emerald-600">正常 {{ num(o.activeUsers) }}</span>
            <span class="text-destructive">封禁 {{ num(o.bannedUsers) }}</span>
          </div>
          <div class="mt-1 text-xs text-muted-foreground">30 天不活跃 {{ num(o.inactiveUsers) }}</div>
        </section>
        <section class="rounded-xl border bg-card p-4">
          <div class="flex items-center justify-between text-xs text-muted-foreground"><span>频道</span><RouterLink v-if="user.hasPermission('channel:read') || user.hasPermission('settings:read')" class="text-primary hover:underline" :to="{ name: 'ConsoleKnowledgeList' }">知识库列表</RouterLink><IconBooks v-else class="size-4" /></div>
          <div class="mt-2 text-2xl font-semibold">{{ num(o.totalChannels) }}</div>
          <div class="mt-2 text-xs text-muted-foreground">公开 {{ num(o.publicChannels) }} · 私有 {{ num(o.privateChannels) }}</div>
        </section>
        <section class="rounded-xl border bg-card p-4">
          <div class="flex items-center justify-between text-xs text-muted-foreground"><span>文件总量</span><IconFileText class="size-4" /></div>
          <div class="mt-2 text-2xl font-semibold">{{ num(o.totalFiles) }}</div>
          <div class="mt-2 text-xs text-muted-foreground">{{ bytes(o.storageBytes) }} 已存储</div>
        </section>
        <section class="rounded-xl border bg-card p-4">
          <div class="flex items-center justify-between text-xs text-muted-foreground"><span>问答请求</span><button v-if="supportsDetails" class="text-primary hover:underline" @click="details = { view: 'requests' }">请求日志</button><IconActivity v-else class="size-4" /></div>
          <div class="mt-2 text-2xl font-semibold">{{ num(o.qaRequests) }}</div>
          <div class="mt-2 text-xs text-muted-foreground">今日 {{ num(o.qaToday) }} · 7 天 {{ num(o.qaWeek) }}</div>
        </section>
      </div>

      <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section class="rounded-xl border bg-card">
          <header class="flex flex-col gap-1 border-b px-4 py-3">
            <div class="flex items-center justify-between">
              <h2 class="text-sm font-semibold">请求趋势</h2>
              <Button v-if="supportsDetails" size="xs" variant="outline" @click="showTrend = true">查看趋势</Button>
            </div>
            <p class="text-xs text-muted-foreground">近 14 天问答 / 检索 / LLM 调用（分层堆叠）</p>
          </header>
          <div class="px-2 pb-3 pt-4">
            <DashboardTrendChart :data="data?.trends ?? []" :height="240" />
          </div>
        </section>

        <section class="rounded-xl border bg-card">
          <header class="flex flex-wrap items-center justify-between gap-1 border-b px-4 py-3">
            <h2 class="text-sm font-semibold">质量指标</h2>
            <div v-if="supportsDetails" class="flex gap-1">
              <Button size="xs" variant="outline" @click="details = { view: 'requests', initialFilter: 'EMPTY' }">空召回</Button>
              <Button size="xs" variant="outline" @click="details = { view: 'requests', initialFilter: 'REFUSED' }">拒答</Button>
            </div>
          </header>
          <div class="grid grid-cols-2 gap-px bg-border">
            <div class="bg-card p-4"><div class="text-xs text-muted-foreground">非空召回率</div><div class="mt-1 text-xl font-semibold">{{ pct(o.retrievalHitRate) }}</div></div>
            <div class="bg-card p-4"><div class="text-xs text-muted-foreground">未执行在线检索</div><div class="mt-1 text-xl font-semibold">{{ pct(o.noRetrievalRate) }}</div></div>
            <div class="bg-card p-4"><div class="text-xs text-muted-foreground">拒绝回答</div><div class="mt-1 text-xl font-semibold">{{ pct(o.refusalRate) }}</div></div>
            <div class="bg-card p-4"><div class="text-xs text-muted-foreground">近 7 天回访用户占比</div><div class="mt-1 text-xl font-semibold">{{ pct(o.sessionRetentionRate) }}</div></div>
            <div class="bg-card p-4"><div class="text-xs text-muted-foreground">会话平均消息数</div><div class="mt-1 text-xl font-semibold">{{ o.avgRounds }}</div></div>
            <div class="bg-card p-4"><div class="text-xs text-muted-foreground">会话数</div><div class="mt-1 text-xl font-semibold">{{ num(o.conversations) }}</div></div>
          </div>
        </section>
      </div>

      <div class="grid gap-4 xl:grid-cols-3">
        <section class="rounded-xl border bg-card">
          <header class="border-b px-4 py-3"><h2 class="text-sm font-semibold">新增用户</h2></header>
          <div class="grid grid-cols-3 divide-x">
            <div class="p-4"><div class="text-xs text-muted-foreground">今日</div><div class="mt-1 text-lg font-semibold">{{ num(o.newUsersToday) }}</div></div>
            <div class="p-4"><div class="text-xs text-muted-foreground">近 7 天</div><div class="mt-1 text-lg font-semibold">{{ num(o.newUsersWeek) }}</div></div>
            <div class="p-4"><div class="text-xs text-muted-foreground">近 30 天</div><div class="mt-1 text-lg font-semibold">{{ num(o.newUsersMonth) }}</div></div>
          </div>
        </section>
        <section class="rounded-xl border bg-card xl:col-span-2">
          <header class="flex items-center justify-between border-b px-4 py-3">
            <h2 class="text-sm font-semibold">文件格式分布</h2>
            <span class="text-xs text-muted-foreground">{{ num(o.totalFiles) }} 个文件</span>
          </header>
          <div class="flex flex-col gap-2 p-4">
            <div v-if="!data?.fileTypes?.length" class="py-6 text-center text-sm text-muted-foreground">暂无文件</div>
            <div v-for="item in data?.fileTypes" :key="item.type" class="grid grid-cols-[56px_minmax(0,1fr)_100px] items-center gap-2 text-xs">
              <span class="font-mono text-muted-foreground">{{ item.type }}</span>
              <div class="h-2 overflow-hidden rounded-full bg-muted">
                <div class="h-full rounded-full bg-primary/70" :style="{ width: `${(item.count / maxFile) * 100}%` }" />
              </div>
              <span class="text-right text-muted-foreground">{{ num(item.count) }} · {{ bytes(item.bytes) }}</span>
            </div>
          </div>
        </section>
      </div>

      <section class="rounded-xl border bg-card">
        <header class="flex flex-col gap-1 border-b px-4 py-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">检索与生成性能</h2>
            <Button v-if="supportsDetails" size="xs" variant="outline" @click="details = { view: 'requests', initialFilter: 'SLOWEST' }">慢请求明细</Button>
          </div>
          <p class="text-xs text-muted-foreground">延迟统计来自成功问答请求</p>
        </header>
        <div class="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-6">
          <div><div class="text-xs text-muted-foreground">平均召回</div><div class="mt-1 text-lg font-semibold">{{ ms(data?.latency.avgRetrievalMs) }}</div></div>
          <div><div class="text-xs text-muted-foreground">平均重排</div><div class="mt-1 text-lg font-semibold">{{ ms(data?.latency.avgRerankMs) }}</div></div>
          <div><div class="text-xs text-muted-foreground">总问答均值</div><div class="mt-1 text-lg font-semibold">{{ ms(data?.latency.avgQaMs) }}</div></div>
          <div><div class="text-xs text-muted-foreground">P50</div><div class="mt-1 text-lg font-semibold">{{ ms(data?.latency.p50QaMs) }}</div></div>
          <div><div class="text-xs text-muted-foreground">P90</div><div class="mt-1 text-lg font-semibold">{{ ms(data?.latency.p90QaMs) }}</div></div>
          <div><div class="text-xs text-muted-foreground">P99</div><div class="mt-1 text-lg font-semibold">{{ ms(data?.latency.p99QaMs) }}</div></div>
        </div>
      </section>

      <div class="grid gap-4 xl:grid-cols-2">
        <section class="rounded-xl border bg-card">
          <header class="flex items-center justify-between border-b px-4 py-3">
            <h2 class="text-sm font-semibold">模型调用</h2>
            <Button v-if="supportsDetails" size="xs" variant="outline" @click="details = { view: 'models' }">全部模型</Button>
          </header>
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-muted/40 text-xs text-muted-foreground">
                <tr><th class="px-4 py-2 text-left font-medium">模型</th><th class="px-4 py-2 text-right font-medium">{{ supportsDetails ? '请求' : '生成' }}</th><th class="px-4 py-2 text-right font-medium">输入</th><th class="px-4 py-2 text-right font-medium">输出</th><th class="px-4 py-2 text-right font-medium">错误</th></tr>
              </thead>
              <tbody>
                <tr v-for="m in data?.models" :key="m.key || m.modelName" class="border-t">
                  <td class="px-4 py-2">
                    <button v-if="supportsDetails" class="break-all text-left text-primary hover:underline" @click="details = { view: 'requests', model: m.key }">{{ m.modelName }}</button>
                    <span v-else>{{ m.modelName }}</span>
                  </td>
                  <td class="px-4 py-2 text-right">{{ num(m.requests ?? m.calls) }}</td>
                  <td class="px-4 py-2 text-right">{{ num(m.inputTokens) }}</td>
                  <td class="px-4 py-2 text-right">{{ num(m.outputTokens) }}</td>
                  <td class="px-4 py-2 text-right" :class="{ 'text-destructive': m.errors > 0 }">
                    <button v-if="m.errors && supportsDetails" class="underline underline-offset-4" :aria-label="m.modelName + ' 错误'" @click="details = { view: 'requests', model: m.key, initialFilter: 'FAILED' }">{{ num(m.errors) }}</button>
                    <span v-else>{{ num(m.errors) }}</span>
                  </td>
                </tr>
                <tr v-if="!data?.models?.length"><td colspan="5" class="px-4 py-8 text-center text-sm text-muted-foreground">暂无调用数据</td></tr>
              </tbody>
            </table>
          </div>
          <div class="grid grid-cols-3 divide-x border-t text-xs">
            <div class="p-3"><div class="text-muted-foreground">问答请求</div><div class="mt-1 text-base font-semibold">{{ num(o.qaRequests) }}</div></div>
            <div class="p-3"><div class="text-muted-foreground">LLM 生成调用</div><div class="mt-1 text-base font-semibold">{{ num(o.llmCalls) }}</div></div>
            <div class="p-3"><div class="text-muted-foreground">检索请求</div><div class="mt-1 text-base font-semibold">{{ num(o.retrievalRequests) }}</div></div>
          </div>
        </section>

        <section class="rounded-xl border bg-card">
          <header class="flex items-center justify-between border-b px-4 py-3">
            <h2 class="text-sm font-semibold">Token 消耗 <span class="text-xs font-normal text-muted-foreground">· 输入 / 输出</span></h2>
            <Button v-if="supportsDetails" size="xs" variant="outline" @click="details = { view: 'tokens' }">消耗明细</Button>
          </header>
          <div class="grid gap-4 p-4 md:grid-cols-2">
            <div>
              <div class="mb-2 text-xs font-medium text-muted-foreground">按用户</div>
              <div v-for="t in data?.tokensByUser" :key="t.key || t.name" class="flex items-center justify-between border-b py-2 text-sm last:border-0">
                <span class="truncate">{{ t.name }}</span><span class="shrink-0 text-xs text-muted-foreground">{{ num(t.inputTokens) }} / {{ num(t.outputTokens) }}</span>
              </div>
              <div v-if="!data?.tokensByUser?.length" class="py-6 text-center text-xs text-muted-foreground">暂无数据</div>
            </div>
            <div>
              <div class="mb-2 text-xs font-medium text-muted-foreground">按模型</div>
              <div v-for="t in data?.tokensByModel" :key="t.key || t.name" class="flex items-center justify-between border-b py-2 text-sm last:border-0">
                <span class="truncate">{{ t.name }}</span><span class="shrink-0 text-xs text-muted-foreground">{{ num(t.inputTokens) }} / {{ num(t.outputTokens) }}</span>
              </div>
              <div v-if="!data?.tokensByModel?.length" class="py-6 text-center text-xs text-muted-foreground">暂无数据</div>
            </div>
          </div>
        </section>
      </div>

      <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section v-if="ops && supportsDetails" class="min-w-0 rounded-xl border bg-card">
          <header class="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <h2 class="text-sm font-semibold">底层运维监控</h2>
            <Badge variant="outline">{{ ops.alertEmailEnabled ? '邮件告警已开启' : '邮件告警已关闭' }}</Badge>
          </header>
          <div class="grid gap-px bg-border sm:grid-cols-2">
            <div class="space-y-2 bg-card p-4 text-xs">
              <div class="flex items-center justify-between gap-2"><span class="flex items-center gap-2 font-medium"><IconFileText class="size-4" />文档队列 · PostgreSQL</span>
                <Button v-if="canInspectJobs" size="xs" variant="outline" @click="details = { view: 'jobs' }">任务明细</Button>
              </div>
              <div class="text-sm font-semibold tabular-nums">等待 {{ ops.queueBacklog }} · 运行 {{ ops.queueRunning }} ·
                <button v-if="canInspectJobs && ops.queueUnresolved" class="text-destructive underline underline-offset-4" @click="details = { view: 'jobs', initialFilter: 'UNRESOLVED' }">未解决 {{ ops.queueUnresolved }}</button>
                <span v-else>未解决 {{ ops.queueUnresolved }}</span>
              </div>
              <p class="text-muted-foreground">等待重试 {{ ops.queueRetry }} · 租约到期 {{ ops.queueExpired }} · 队列占用 {{ ops.queueRunning + ops.queueBacklog }} / 告警阈值 {{ ops.queueAlertDepth }}</p>
              <p class="text-muted-foreground">近 10 分钟完成 {{ ops.queueConsumeRate }} 次/分</p>
              <p class="text-muted-foreground">24h 失败 {{ ops.queueFailed }} 次 · {{ pct(ops.jobFailureRate) }} · 阈值 {{ ops.failureAlertPercent }}%</p>
            </div>
            <div class="space-y-2 bg-card p-4 text-xs">
              <div class="flex items-center justify-between"><span class="flex items-center gap-2 font-medium"><IconActivity class="size-4" />Embedding · 近 10 分钟</span>
                <Button v-if="canInspectJobs" size="xs" variant="outline" @click="details = { view: 'embedding' }">调用记录</Button>
              </div>
              <div class="text-sm font-semibold" :class="{ 'text-destructive': ops.embeddingUnhealthy }">
                {{ ops.embeddingSuccessRate == null ? '暂无调用数据' : '成功率 ' + ops.embeddingSuccessRate.toFixed(2) + '%' }}
              </div>
              <p class="text-muted-foreground">调用 {{ ops.embeddingCalls }} · 失败 {{ ops.embeddingFailures }} · 连续失败 {{ ops.consecutiveFailures }}</p>
              <p class="text-muted-foreground">成功率低于 90% 或连续失败达到 {{ ops.healthFailureThreshold }} 次时告警</p>
            </div>
            <div class="space-y-2 bg-card p-4 text-xs">
              <div class="flex items-center gap-2 font-medium"><IconDatabase class="size-4" />向量索引 · HNSW</div>
              <div class="text-sm font-semibold">文本 {{ bytes(ops.vectorIndexBytes) }} · 视觉 {{ bytes(ops.visualIndexBytes) }}</div>
              <p class="text-muted-foreground">未就绪索引 {{ ops.invalidIndexes }} · 数据库连接 {{ ops.dbConnections }} · 当前慢查询 {{ ops.slowQueries }}</p>
            </div>
            <div class="space-y-2 bg-card p-4 text-xs">
              <div class="flex items-center gap-2 font-medium"><IconServer class="size-4" />会话与存储</div>
              <div>SSE 在线用户 {{ ops.sseOnline }} · Redis {{ ops.redisMemory }} · 命中率 {{ ops.redisHitRate == null ? '—' : pct(ops.redisHitRate) }}</div>
              <p class="text-muted-foreground">文档逻辑用量 {{ bytes(ops.minioStorageBytes) }} · 临时文件保留配置 {{ ops.lifecycleDays ?? '—' }} 天</p>
            </div>
          </div>
        </section>

        <section v-else-if="ops" class="rounded-xl border bg-card">
          <header class="border-b px-4 py-3"><h2 class="text-sm font-semibold">底层运维监控</h2></header>
          <div class="grid gap-4 p-4 text-sm sm:grid-cols-2">
            <p>SSE 在线用户 {{ ops.sseOnline }}</p>
            <p>处理中 文档 {{ ops.documentQueue }} · 向量 {{ ops.vectorQueue }}</p>
            <p>数据库连接 {{ ops.dbConnections }} · 当前慢查询 {{ ops.slowQueries }}</p>
            <p>Redis {{ ops.redisMemory }} · 命中率 {{ ops.redisHitRate == null ? '—' : pct(ops.redisHitRate) }}</p>
            <p>文档逻辑用量 {{ bytes(ops.minioStorageBytes) }}</p>
            <p>计划任务已启用 {{ ops.scheduledEnabled }} · 最近失败 {{ ops.scheduledFailed }}</p>
          </div>
        </section>

        <section class="rounded-xl border bg-card">
          <header class="flex items-center justify-between border-b px-4 py-3">
            <h2 class="text-sm font-semibold">问答错误分布</h2>
            <Button v-if="supportsDetails" size="xs" variant="outline" @click="details = { view: 'requests', initialFilter: 'FAILED' }">失败日志</Button>
          </header>
          <div class="p-4">
            <div v-for="e in data?.errorCodes" :key="e.errorType" class="mb-2 flex items-center justify-between text-sm">
              <button v-if="supportsDetails" class="font-mono text-xs text-primary hover:underline" @click="details = { view: 'requests', errorType: e.errorType }">{{ e.errorType }}</button>
              <span v-else class="font-mono text-xs">{{ e.errorType }}</span><span class="text-muted-foreground">{{ num(e.count) }}</span>
            </div>
            <div v-if="!data?.errorCodes?.length" class="py-8 text-center text-sm text-muted-foreground">暂无问答失败记录</div>
          </div>
        </section>
      </div>

      <section class="rounded-xl border bg-card">
        <header class="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <h2 class="text-sm font-semibold">计划任务 <span v-if="supportsDetails && ops" class="text-xs font-normal text-muted-foreground">· 已启用 {{ ops.scheduledEnabled }} · 从未执行 {{ ops.scheduledNeverRun }} · 最近失败 {{ ops.scheduledFailed }}</span></h2>
          <Button v-if="canInspectTasks && supportsDetails" size="xs" variant="outline" @click="details = { view: 'tasks' }">执行历史</Button>
        </header>
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="bg-muted/40 text-xs text-muted-foreground"><tr><th class="px-4 py-2 text-left font-medium">任务</th><th class="px-4 py-2 text-left font-medium">状态</th><th class="px-4 py-2 text-left font-medium">最近执行</th><th class="px-4 py-2 text-left font-medium">结果</th></tr></thead>
            <tbody>
              <tr v-for="t in data?.tasks" :key="t.code" class="border-t">
                <td class="px-4 py-2"><button v-if="canInspectTasks && supportsDetails" class="font-medium text-primary hover:underline" @click="details = { view: 'tasks', search: t.name }">{{ t.name }}</button><div v-else class="font-medium">{{ t.name }}</div><div class="font-mono text-[10px] text-muted-foreground">{{ t.code }}</div></td>
                <td class="px-4 py-2"><Badge :variant="t.lastStatus === 'SUCCESS' ? 'default' : t.lastStatus === 'FAILED' ? 'destructive' : 'secondary'">{{ t.enabled ? (t.lastStatus || '从未执行') : '已停用' }}</Badge></td>
                <td class="px-4 py-2 text-xs text-muted-foreground">{{ t.lastRunAt || '-' }}</td>
                <td class="max-w-xs truncate px-4 py-2 text-xs text-muted-foreground">{{ t.lastMessage || '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
