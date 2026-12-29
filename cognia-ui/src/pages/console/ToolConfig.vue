<template>
  <div class="flex flex-col gap-4 p-4 md:p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex flex-col gap-1">
        <h1 class="flex items-center gap-2 text-xl font-semibold">
          <IconTool class="size-5 text-muted-foreground" />
          工具配置
        </h1>
        <p class="text-sm text-muted-foreground">
          按工具管理站点权限。桌面端还会检查本机授权，停用不会撤销已经执行的操作。
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Badge v-if="settings.updatedAt" variant="outline" class="h-8 px-3">
          更新于 {{ settings.updatedAt }}
        </Badge>
        <Button variant="outline" size="sm" :disabled="loading || saving" @click="loadSettings">
          <IconRefresh class="mr-1 size-4" />重新加载
        </Button>
        <Button v-if="canUpdate" :disabled="loading || saving || !isDirty" @click="saveSettings">
          <Spinner v-if="saving" class="mr-2" />保存配置
        </Button>
      </div>
    </div>

    <Alert v-if="!canUpdate" variant="destructive">
      <IconAlertTriangle class="size-4" />
      <AlertDescription>当前账户只有查看工具配置的权限，如需修改请联系管理员。</AlertDescription>
    </Alert>
    <Alert v-if="error" variant="destructive">
      <IconAlertTriangle class="size-4" />
      <AlertDescription>{{ error }}</AlertDescription>
    </Alert>

    <div v-if="loading" class="flex h-64 items-center justify-center rounded-xl border">
      <Spinner class="size-6" />
    </div>

    <form v-else-if="snapshot" class="flex flex-col gap-4" @submit.prevent="saveSettings">
      <fieldset :disabled="!canUpdate" class="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
        <section class="divide-y rounded-xl border bg-card">
          <header class="space-y-1 px-4 py-3">
            <h2 class="text-sm font-semibold">桌面端 · Agent 运行限制</h2>
            <p class="text-xs text-muted-foreground">按单次研究任务计算。前三项及规划预算填 0 表示该项不限。修改后从下一次任务生效。</p>
          </header>
          <div class="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-4">
            <div v-for="[key, title, min, max] in counters" :key="key" class="grid gap-2">
              <Label :for="'agent-' + key">{{ title }}</Label>
              <Input :id="'agent-' + key" v-model.number="form.agent[key]" type="number" :min="min" :max="max" required />
            </div>
            <div class="grid gap-2">
              <Label for="agent-ceiling">允许的最高权限</Label>
              <Select v-model="form.agent.permissionCeiling" :disabled="!canUpdate || saving">
                <SelectTrigger id="agent-ceiling" class="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ask">请求批准</SelectItem>
                  <SelectItem value="auto">帮我批准</SelectItem>
                  <SelectItem value="full">完全访问权限</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p class="col-span-full text-xs leading-relaxed text-muted-foreground">
              规划预算累计输入和输出，不含最终回答。关闭预算限制后仍会统计用量，建议保留轮次或工具调用上限。单次输出同时受模型上限约束。只重试规划请求，不自动重放工具。用户可在允许范围内选择权限。
            </p>
          </div>
          <SettingSwitchRow title="不限制规划预算" description="不按累计 token 用量停止规划。重新启用预算时可调整限额。"
            :model-value="form.agent.tokenBudget === 0" @update:model-value="toggleUnlimited" />
          <SettingSwitchRow title="显示运行计数" description="在输入框下方的会话统计中显示规划轮次、工具调用次数、规划用量和折叠记录数"
            :model-value="form.agent.showCounts" @update:model-value="form.agent.showCounts = $event" />
        </section>
        <div class="grid items-start gap-4 lg:grid-cols-2">
          <section v-for="group in toolGroups" :key="group.title" class="rounded-xl border bg-card">
            <header class="flex items-center justify-between gap-2 border-b px-4 py-3">
              <h2 class="text-sm font-semibold">{{ group.title }}</h2>
              <Badge variant="secondary">{{ group.tools.filter(([name]) => !form.disabledTools.includes(name)).length }} / {{ group.tools.length }} 已启用</Badge>
            </header>
            <div class="divide-y">
              <SettingSwitchRow v-for="[name, label, hint] in group.tools" :key="name" :title="label"
                :description="name + ' · ' + hint" :disabled="!canUpdate || saving"
                :model-value="!form.disabledTools.includes(name)" @update:model-value="toggle(name, $event)" />
            </div>
          </section>
        </div>
        <section class="rounded-xl border bg-card">
          <header class="flex flex-col gap-1 border-b px-4 py-3">
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-sm font-semibold">联网搜索服务</h2>
              <Badge v-if="settings.webSearchApiKeyConfigured" variant="secondary">密钥已配置</Badge>
            </div>
            <p class="text-xs text-muted-foreground">
              配置 web_search 使用的搜索服务端点与密钥，并控制 web_search / web_fetch 是否启用。
            </p>
          </header>
          <div class="flex flex-col divide-y">
            <SettingSwitchRow
              title="启用联网搜索"
              description="关闭后所有用户和频道都无法调用 web_search；仍需配置搜索端点与密钥"
              :model-value="form.webSearchEnabled"
              @update:model-value="form.webSearchEnabled = $event"
            />
            <SettingSwitchRow
              title="启用网页抓取"
              description="允许模型通过 web_fetch 抓取单个网页并转为纯文本 / Markdown"
              :model-value="form.webFetchEnabled"
              @update:model-value="form.webFetchEnabled = $event"
            />
          </div>
          <div class="grid gap-4 border-t p-4 md:grid-cols-2">
            <div class="grid gap-2 md:col-span-2">
              <Label for="search-endpoint">搜索端点</Label>
              <Input
                id="search-endpoint"
                v-model="form.webSearchEndpoint"
                autocomplete="off"
                placeholder="https://api.tavily.com/search"
              />
              <p class="text-xs text-muted-foreground">
                兼容 Tavily / SearXNG 等返回 JSON 的搜索服务；未配置时 web_search 工具不会启用。
              </p>
            </div>
            <div class="grid gap-2">
              <Label for="search-api-key">搜索 API Key</Label>
              <Input
                id="search-api-key"
                v-model="form.webSearchApiKey"
                type="password"
                autocomplete="new-password"
                :disabled="form.clearWebSearchApiKey"
                :placeholder="settings.webSearchApiKeyConfigured ? '已配置，留空保持不变' : '请输入搜索 API Key'"
              />
              <p class="text-xs text-muted-foreground">密钥加密存储；留空不修改。</p>
            </div>
            <div class="grid gap-2">
              <Label for="search-max-results">最大结果数</Label>
              <Input
                id="search-max-results"
                v-model.number="form.maxResults"
                type="number"
                min="1"
                max="10"
              />
              <p class="text-xs text-muted-foreground">单次 web_search 返回的结果条数，默认 5，范围 1–10。</p>
            </div>
            <div v-if="settings.webSearchApiKeyConfigured" class="flex items-center gap-2 md:col-span-2">
              <Checkbox
                id="clear-search-api-key"
                :model-value="form.clearWebSearchApiKey"
                @update:model-value="value => (form.clearWebSearchApiKey = value === true)"
              />
              <Label for="clear-search-api-key" class="font-normal">清除已保存的 Key</Label>
            </div>
            <p class="text-xs text-muted-foreground md:col-span-2">
              修改后保存立即生效；未配置搜索端点或密钥时，web_search 工具不会启用，web_fetch 不受影响。
            </p>
          </div>
        </section>
      </fieldset>

      <div class="flex flex-wrap items-center gap-3 rounded-xl border bg-muted/30 px-4 py-3 text-sm">
        <IconInfoCircle class="size-4 text-muted-foreground" />
        <span class="text-muted-foreground">
          联网搜索总开关与「允许用户自行关闭」等权限策略在检索参数配置中维护。
        </span>
        <RouterLink to="/console/system/retrieval" class="ml-auto font-medium text-primary hover:underline">
          前往检索参数配置
        </RouterLink>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { toast } from 'vue-sonner'
import { IconAlertTriangle, IconInfoCircle, IconRefresh, IconTool } from '@tabler/icons-vue'
import { toolApi } from '@/api'
import { useUserStore } from '@/stores/user'
import type { ToolSettings, UpdateToolSettingsPayload } from '@/types/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Spinner } from '@/components/ui/spinner'
import SettingSwitchRow from '@/components/console/SettingSwitchRow.vue'

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const counters = [
  ['maxSteps', '规划轮次上限', 0, 10000],
  ['maxTools', '工具总调用上限', 0, 10000],
  ['maxPerTool', '单个工具调用上限', 0, 10000],
  ['maxRetries', '连续重试上限', 0, 5],
  ['tokenBudget', '规划预算（tokens）', 0, 10000000],
  ['maxOutputTokens', '每轮输出（tokens）', 256, 32000],
  ['resultChars', '工具结果每页字符数', 6000, 32000],
] as const
const agentDefaults: NonNullable<ToolSettings['agent']> = {
  maxSteps: 0, maxTools: 0, maxPerTool: 0, maxRetries: 2, resultChars: 16000,
  tokenBudget: 256000, maxOutputTokens: 4096, showCounts: true, permissionCeiling: 'full',
}
const toolGroups = [
  { title: '知识库与重排', tools: [
    ['rag_retrieve', '知识库检索', '控制频道检索和研究模式的检索工具'],
    ['rerank', '相关性重排', '控制检索结果重排和独立重排工具'],
  ] },
  { title: '桌面端 · 记忆', tools: [
    ['memory_search', '检索记忆', '按关键词查找已启用的个人、工作空间和当前任务记忆'],
    ['memory_append', '追加记忆', '允许 Agent 保存偏好、项目约定和任务进度'],
    ['memory_edit', '编辑记忆', '允许 Agent 修订自动记忆，手动添加的内容始终只读'],
  ] },
  { title: '桌面端 · 插件', tools: [
    ['mcp_list', '发现插件工具', '允许连接 MCP 服务器和读取工具说明。关闭后插件调用也会停用'],
    ['mcp_call', '调用插件工具', '允许研究任务调用已启用的 MCP 工具。本机进程还需启用运行命令'],
  ] },
  { title: '桌面端 · Office', tools: [
    ['office_read', '查看 Office 文件', '使用 LibreOffice UNO 读取文档、表格和幻灯片'],
    ['office_create', '创建 Office 文件', '创建演示文稿、文档或工作簿并复核内容'],
    ['office_convert', '转换 Office 文件', '在同类 Office 格式之间转换，或导出 PDF'],
    ['office_edit', '编辑 Office 文件', '按当前权限修改并另存副本'],
  ] },
  { title: '桌面端 · 文件与搜索', tools: [
    ['read_file', '读取文本', '读取本地文本文件'],
    ['write_file', '写入文本', '创建或覆盖文本文件'],
    ['edit_file', '编辑文本', '替换唯一匹配的原文'],
    ['search_text', '搜索文本', '按关键字定位匹配行'],
    ['file_info', '查看元信息', '查询类型、大小和修改时间'],
  ] },
  { title: '桌面端 · 目录与执行', tools: [
    ['list_directory', '列出目录', '查看目录的直接子项'],
    ['list_files', '列出文件', '按名称筛选文件'],
    ['make_directory', '创建目录', '在工作空间内新建目录'],
    ['calculate', '数学计算', '计算算术表达式'],
    ['run_command', '运行命令', '可访问工作空间外的数据，管理员命令需要单次确认和系统授权'],
  ] },
] as const
function toggle(name: string, enabled: boolean) {
  const disabled = new Set(form.disabledTools)
  if (enabled) disabled.delete(name)
  else disabled.add(name)
  form.disabledTools = [...disabled].sort()
}

const userStore = useUserStore()
const canUpdate = computed(
  () => userStore.hasPermission('settings:update') || userStore.hasPermission('tool:update'),
)

const loading = ref(true)
const saving = ref(false)
const error = ref('')
const snapshot = ref('')
const settings = reactive<ToolSettings>({
  webSearchEnabled: true,
  webSearchEndpoint: '',
  webSearchApiKeyConfigured: false,
  webFetchEnabled: true,
  maxResults: 5,
})
const form = reactive({
  agent: { ...agentDefaults },
  disabledTools: [] as string[],
  webSearchEnabled: true,
  webSearchEndpoint: '',
  webSearchApiKey: '',
  clearWebSearchApiKey: false,
  webFetchEnabled: true,
  maxResults: 5,
})

const isDirty = computed(() => !!snapshot.value && JSON.stringify(buildPayload()) !== snapshot.value)

function apply(value: ToolSettings) {
  Object.assign(settings, value)
  form.agent = { ...agentDefaults, ...value.agent }
  form.disabledTools = [...(value.disabledTools ?? [])].sort()
  form.webSearchEnabled = value.webSearchEnabled ?? true
  form.webSearchEndpoint = value.webSearchEndpoint ?? ''
  form.webSearchApiKey = ''
  form.clearWebSearchApiKey = false
  form.webFetchEnabled = value.webFetchEnabled ?? true
  form.maxResults = value.maxResults ?? 5
  snapshot.value = JSON.stringify(buildPayload())
}

function buildPayload(): UpdateToolSettingsPayload {
  const payload: UpdateToolSettingsPayload = {
    agent: { ...form.agent },
    disabledTools: form.disabledTools,
    webSearchEnabled: form.webSearchEnabled,
    webFetchEnabled: form.webFetchEnabled,
    maxResults: form.maxResults,
  }
  const endpoint = form.webSearchEndpoint.trim()
  payload.webSearchEndpoint = endpoint
  if (form.clearWebSearchApiKey) {
    payload.clearWebSearchApiKey = true
  } else {
    const apiKey = form.webSearchApiKey.trim()
    if (apiKey) payload.webSearchApiKey = apiKey
  }
  return payload
}

async function loadSettings() {
  loading.value = true
  error.value = ''
  try {
    apply(await toolApi.getSettings())
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载工具配置失败'
  } finally {
    loading.value = false
  }
}

let previousBudget = agentDefaults.tokenBudget
function toggleUnlimited(unlimited: boolean) {
  if (unlimited && form.agent.tokenBudget >= 4096) previousBudget = form.agent.tokenBudget
  form.agent.tokenBudget = unlimited ? 0 : previousBudget
}

async function saveSettings() {
  for (const [key, title, min, max] of counters) {
    const value = form.agent[key]
    if (key === 'tokenBudget' && value > 0 && value < 4096) {
      toast.error('规划预算须为 0 或至少 4096 tokens')
      return
    }
    if (!Number.isInteger(value) || value < min || value > max) {
      toast.error(title + '需为 ' + min + '–' + max + ' 之间的整数')
      return
    }
  }
  if (!Number.isInteger(form.maxResults) || form.maxResults < 1 || form.maxResults > 10) {
    toast.error('最大结果数需为 1–10 之间的整数')
    return
  }
  saving.value = true
  error.value = ''
  try {
    apply(await toolApi.updateSettings(buildPayload()))
    toast.success('工具配置已保存')
  } catch (err) {
    error.value = err instanceof Error ? err.message : '保存工具配置失败'
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  void loadSettings()
})
</script>
