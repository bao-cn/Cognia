<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { IconChevronLeft, IconChevronRight, IconRefresh, IconSearch } from '@tabler/icons-vue'
import { ingestionApi, type IngestionJob, type IngestionDetail } from '@/api/ingestion'
import type { PageResult } from '@/types/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

defineProps<{canUpdate:boolean}>()
const emit = defineEmits<{changed:[]}>()
const statuses:Record<string,string> = { QUEUED:'等待中', RUNNING:'处理中', SUCCEEDED:'已完成', DEAD:'失败', CANCELLED:'已取消' }
const steps:Record<string,string> = { PARSE:'文档解析', EMBED:'向量化', VISUAL:'视觉索引' }
const documentStates:Record<string,string> = { PENDING:'待处理', PROCESSING:'处理中', READY:'已就绪', FAILED:'失败', DELETED:'已删除' }
const data = ref<PageResult<IngestionJob>>()
const status = ref('all')
const step = ref('all')
const keyword = ref('')
const size = ref('20')
const busy = ref(false)
const error = ref('')
const selected = ref('')
const detail = ref<IngestionDetail>()
const job = computed(()=>detail.value?.job)
const detailError = ref('')
const retrying = ref('')
const page = computed(()=>Number(data.value?.page || 1))
const pages = computed(()=>Math.max(1,Number(data.value?.pages || 1)))
let sequence = 0
let inspection = 0

function duration(value?:number) {
  if (value == null) return '—'
  if (value < 1000) return value + ' 毫秒'
  if (value < 60000) return (value / 1000).toFixed(1) + ' 秒'
  return Math.floor(value / 60000) + ' 分 ' + Math.floor(value % 60000 / 1000) + ' 秒'
}
function bytes(value?:number) {
  if (value == null) return '—'
  return value < 1024 ? value+' B' : value < 1048576 ? (value/1024).toFixed(1)+' KB' : (value/1048576).toFixed(2)+' MB'
}
function variant(value:string) {
  return value==='DEAD' ? 'destructive' : value==='SUCCEEDED' ? 'secondary' : 'outline'
}
async function load(target = 1) {
  const current = ++sequence
  busy.value = true
  error.value = ''
  try {
    const result = await ingestionApi.jobs({page:target, size:Number(size.value), keyword:keyword.value.trim(),
      status:status.value==='all' ? '' : status.value, step:step.value==='all' ? '' : step.value})
    if (current===sequence) data.value = result
  } catch (e) {
    if (current===sequence) error.value = e instanceof Error ? e.message : '无法读取任务'
  } finally { if (current===sequence) busy.value=false }
}
async function inspect(id:string) {
  const current = ++inspection
  selected.value = id
  detail.value = undefined
  detailError.value = ''
  if (!id) return
  try {
    const result = await ingestionApi.detail(id)
    if (inspection===current) detail.value=result
  } catch (e) {
    if (inspection===current) detailError.value = e instanceof Error ? e.message : '无法读取任务详情'
  }
}
async function requeue(id:string) {
  if (retrying.value) return
  retrying.value = id
  try {
    await ingestionApi.requeue(id)
    toast.success('已重新入队')
    emit('changed')
  } catch (e) { toast.error(e instanceof Error ? e.message : '重新入队失败') }
  finally {
    retrying.value = ''
    if (selected.value===id) void inspect(id)
    void load(page.value)
  }
}
function refresh() { void load(page.value) }
function reset() { keyword.value=''; step.value=status.value='all'; void load() }
defineExpose({refresh})
onMounted(()=>load())
</script>

<template>
  <section class="min-w-0 rounded-xl border bg-card" aria-label="最近任务">
    <header class="flex flex-wrap items-center justify-between gap-3 border-b p-4">
      <div class="flex items-center gap-2"><h2 class="text-sm font-semibold">最近任务</h2><Badge variant="secondary">{{ data?.total ?? 0 }}</Badge></div>
      <div class="flex flex-wrap items-center gap-2">
        <form class="relative" @submit.prevent="load()">
          <Input v-model="keyword" type="search" maxlength="128" class="h-8 w-60 pr-9 text-xs" placeholder="文档、频道名称或任务、文档 ID" aria-label="搜索任务" @search="!keyword && load()" />
          <Button type="submit" aria-label="查询任务" variant="ghost" size="icon-sm" class="absolute top-0 right-0"><IconSearch /></Button>
        </form>
        <Select :model-value="step" @update:model-value="v=>{step=String(v);load()}">
          <SelectTrigger aria-label="筛选步骤" size="sm"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">全部步骤</SelectItem><SelectItem v-for="(label,key) in steps" :key="key" :value="key">{{ label }}</SelectItem></SelectContent>
        </Select>
        <Select :model-value="status" @update:model-value="v=>{status=String(v);load()}">
          <SelectTrigger aria-label="筛选状态" size="sm"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">全部状态</SelectItem><SelectItem v-for="(label,key) in statuses" :key="key" :value="key">{{ label }}</SelectItem></SelectContent>
        </Select>
        <Button variant="outline" size="icon-sm" aria-label="刷新任务" :disabled="busy" @click="refresh"><IconRefresh :class="busy && 'animate-spin'" /></Button>
      </div>
    </header>
    <div v-if="error" role="alert" class="flex items-center justify-center gap-2 p-8 text-sm text-destructive">{{ error }}<Button size="sm" variant="outline" @click="refresh">重试</Button></div>
    <Table v-else :aria-busy="busy">
      <TableHeader><TableRow><TableHead class="pl-4">文档 / 频道</TableHead><TableHead>步骤</TableHead><TableHead>状态</TableHead>
        <TableHead>尝试</TableHead><TableHead>创建时间</TableHead><TableHead>耗时</TableHead><TableHead class="pr-4 text-right">操作</TableHead></TableRow></TableHeader>
      <TableBody>
        <TableRow v-for="item in data?.records" :key="item.id" class="cursor-pointer" @click="inspect(item.id)">
          <TableCell class="max-w-64 pl-4"><button class="block max-w-full cursor-pointer truncate text-left font-medium hover:underline" :title="item.documentName" @click.stop="inspect(item.id)">{{ item.documentName || '文档 #' + item.documentId }}</button>
            <span class="block truncate text-xs text-muted-foreground">#{{ item.id }} · {{ item.channelName || '无关联频道' }}</span></TableCell>
          <TableCell>{{ steps[item.step] || item.step }}</TableCell>
          <TableCell><Badge :variant="variant(item.status)" :title="item.errorMessage" :class="item.status==='RUNNING' && 'text-blue-600 dark:text-blue-400'">{{ statuses[item.status] || item.status }}</Badge></TableCell>
          <TableCell class="tabular-nums">{{ item.attempts }}/{{ item.maxAttempts }}</TableCell>
          <TableCell class="text-xs tabular-nums">{{ item.createdAt }}</TableCell>
          <TableCell class="text-xs tabular-nums">{{ duration(item.elapsedMs) }}</TableCell>
          <TableCell class="pr-4 text-right">
            <Button v-if="item.canRequeue && canUpdate" variant="ghost" size="sm" :disabled="!!retrying" @click.stop="requeue(item.id)">重新入队</Button>
            <Button variant="ghost" size="sm" @click.stop="inspect(item.id)">详情</Button>
          </TableCell>
        </TableRow>
        <TableRow v-if="!data?.records.length"><TableCell colspan="7" class="h-28 text-center text-muted-foreground"><Spinner v-if="busy" class="mx-auto" />
          <template v-else>暂无任务<Button v-if="keyword || step!=='all' || status!=='all'" variant="link" @click="reset">清除筛选</Button></template>
        </TableCell></TableRow>
      </TableBody>
    </Table>
    <footer v-if="!error" class="flex flex-wrap items-center justify-end gap-3 border-t px-4 py-3 text-xs text-muted-foreground">
      <span class="mr-auto">共 {{ data?.total || 0 }} 条</span>
      <Select :model-value="size" @update:model-value="v=>{size=String(v);load()}">
        <SelectTrigger aria-label="每页条数" size="sm"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem v-for="n in [10,20,50,100]" :key="n" :value="String(n)">{{ n }} 条 / 页</SelectItem></SelectContent>
      </Select>
      <Button size="icon-sm" variant="outline" aria-label="上一页" :disabled="busy || page<=1" @click="load(page-1)"><IconChevronLeft /></Button>
      <span class="tabular-nums">第 {{ page }} / {{ pages }} 页</span>
      <Button size="icon-sm" variant="outline" aria-label="下一页" :disabled="busy || page>=pages" @click="load(page+1)"><IconChevronRight /></Button>
    </footer>
  </section>

  <Sheet :open="!!selected" @update:open="value=>{if (!value) inspect('')}">
    <SheetContent class="w-full gap-0 sm:max-w-lg" :refresh="()=>inspect(selected)">
      <SheetHeader class="border-b pr-20"><SheetTitle>任务详情</SheetTitle><SheetDescription class="break-all">#{{ selected }} · {{job?.documentName || '文档处理'}}</SheetDescription></SheetHeader>
      <p v-if="detailError" role="alert" class="p-5 text-sm text-destructive">{{ detailError }}</p>
      <Spinner v-else-if="!detail || !job" class="m-auto" />
      <div v-else class="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 text-sm">
        <div class="flex items-center gap-2"><strong>{{ steps[job.step] || job.step }}</strong><Badge :variant="variant(job.status)">{{ statuses[job.status] || job.status }}</Badge><span class="ml-auto text-xs text-muted-foreground">已尝试 {{ job.attempts }} / {{ job.maxAttempts }} 次</span></div>
        <section v-if="job.errorMessage" class="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          <h3 class="mb-2 font-medium">{{job.status==='CANCELLED' ? '取消原因' : '最近一次错误'}}</h3>
          <pre class="select-text font-mono text-xs leading-5 break-all whitespace-pre-wrap">{{job.errorMessage}}</pre>
        </section>
        <section><h3 class="mb-3 font-semibold">执行记录</h3>
          <dl>
            <dt>创建时间</dt><dd>{{ job.createdAt }}</dd>
            <template v-if="job.startedAt"><dt>首次开始</dt><dd>{{ job.startedAt }}</dd></template>
            <template v-if="job.status==='QUEUED'"><dt>可调度时间</dt><dd>{{ job.availableAt }}</dd></template>
            <template v-if="job.finishedAt"><dt>结束时间</dt><dd>{{ job.finishedAt }}</dd></template>
            <dt>首次开始后耗时</dt><dd>{{ duration(job.elapsedMs) }}</dd>
            <template v-if="detail.leaseOwner"><dt>执行节点</dt><dd>{{detail.leaseOwner}}</dd><dt>租约到期</dt><dd>{{detail.leaseUntil}}</dd></template>
          </dl>
        </section>
        <section class="border-t pt-4"><h3 class="mb-3 font-semibold">文档与频道</h3>
          <dl>
            <dt>文档 ID</dt><dd>{{ job.documentId }}</dd><dt>频道</dt><dd>{{job.channelName || '—'}} <span v-if="job.channelId">#{{job.channelId}}</span></dd>
            <dt>文档状态</dt><dd>{{ detail.documentStatus ? documentStates[detail.documentStatus] || detail.documentStatus : '文档不存在' }}</dd>
            <dt>文件类型</dt><dd>{{detail.contentType || '—'}}</dd><dt>文件大小</dt><dd>{{bytes(detail.fileSize)}}</dd>
          </dl>
        </section>
        <section v-if="detail.documentStatus" class="border-t pt-4"><h3 class="mb-3 font-semibold">当前版本索引 <span class="font-normal text-muted-foreground">v{{ detail.version }}</span></h3>
          <dl><dt>向量化分段</dt><dd>{{detail.embeddedChunks}} / {{detail.chunks}}</dd><dt>视觉索引</dt><dd>{{detail.visuals}} 张</dd>
            <dt>向量模型</dt><dd>{{detail.embeddingModels || '—'}}</dd><dt>文档处理时间</dt><dd>{{detail.processedAt || '—'}}</dd>
          </dl>
        </section>
      </div>
      <SheetFooter v-if="job?.canRequeue && canUpdate" class="border-t"><Button :disabled="!!retrying" @click="requeue(selected)">重新入队</Button></SheetFooter>
    </SheetContent>
  </Sheet>
</template>

<style scoped>
dl { display:grid;grid-template-columns:auto minmax(0,1fr);gap:.65rem 1rem;font-variant-numeric:tabular-nums }
dt { color:var(--muted-foreground) }
dd { text-align:right;overflow-wrap:anywhere }
</style>
