<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { IconArrowBackUp, IconEye, IconPencil, IconRefresh, IconSearch, IconTextCaption } from '@tabler/icons-vue'
import { toast } from 'vue-sonner'
import { useUserStore } from '@/stores/user'
import { promptApi } from '@/api'
import type { PromptSettings } from '@/types/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'

const groups: Record<string, Record<string, string>> = {
  '对话与上下文': {
    systemPrompt: '系统提示词', language: '回复语言偏好', title: '对话标题生成', titleInput: '首轮问答模板', summaryInput: '压缩输入模板', skills: '技能与用户请求',
    compressionPrompt: '历史对话压缩', json: '结构化 JSON 输出',
  },
  '记忆': { memoryContext: '记忆引用规则', 'agent.memory': 'Agent 记忆维护', memory_search: '检索记忆', memory_append: '追加记忆', memory_edit: '编辑自动记忆' },
  '知识库与文档': {
    ragPrompt: '知识库回答规则', channel: '频道指令模板', retrieved: '检索片段模板', citations: '引用标记与来源', expiredPrompt: '过期知识提醒',
    rerank: 'Ollama 重排', rerankInput: '重排输入模板', imageCaptionPrompt: '图片描述', ocr: '视觉 OCR 识别规则', ocrRequest: '视觉 OCR 提取请求',
  },
  'Agent 研究模式': {
    agentPlanPrompt: '任务规划', 'agent.protocol': '单步动作与阶段汇报', 'agent.paths': '外部路径使用',
    'agent.plugins': 'MCP 插件使用规则',
    'agent.runtime': '内置 Python 与 LibreOffice UNO', 'agent.scratch': '对话文件与交付目录',
    'agent.resumeDiagram': '继续未完成的图表导出',
    'agent.unknownTool': '不可用工具纠正', 'agent.diagramExports': '图表图片导出',
    'agent.imagePreviews': '生成图片的正文预览',
    'agent.downloads': '文件下载提示', 'agent.observations': '历史观察与用户引导',
    'agent.nextAction': '下一步动作格式', agentAnswerPrompt: '最终回答', 'agent.answerEvidence': '执行结果核实',
  },
  'Agent 异常恢复': {
    'agent.emptyAction': '空回复', 'agent.invalidAction': '无效 JSON', 'agent.truncated': '输出截断',
    'agent.checkDelivery': '交付物复核', 'agent.duplicate': '重复操作', 'agent.splitSlides': '长演示文稿分段', 'agent.actionSize': '重试输出长度',
    'agent.retry': '重新生成动作', 'agent.splitCode': '长代码分段', 'agent.stop': '提前终止',
  },
  '检索与联网工具': {
    toolPrompt: '联网工具使用规则', finishTools: '结束工具调用', web_search: '网页搜索',
    web_fetch: '网页内容提取', rag_retrieve: '频道检索', rankTool: '文档重排',
  },
  '本地工具': {
    'tools.mcp_list': '发现 MCP 工具', 'tools.mcp_call': '调用 MCP 工具',
    'tools.office_create': '创建 Office 文件', 'tools.office_convert': '转换 Office 文件',
    'tools.office_read': '读取 Office 文件', 'tools.office_edit': '编辑 Office 文件', 'tools.run_command': '执行命令',
    'tools.read_file': '读取文件', 'tools.write_file': '写入文件', 'tools.edit_file': '编辑文件',
    'tools.list_directory': '列出目录', 'tools.list_files': '列出文件', 'tools.file_info': '文件元信息',
    'tools.make_directory': '创建目录', 'tools.search_text': '搜索文本', 'tools.calculate': '数学计算',
  },
  '群机器人': { botSystemPrompt: '机器人默认系统提示词', botQuestion: '检索资料与问题' },
}
const user = useUserStore()
const canUpdate = computed(() => user.hasPermission('rag:update') || user.hasPermission('settings:update'))
const settings = ref<PromptSettings>()
const defaults = ref<PromptSettings>()
const query = ref('')
const group = ref('全部')
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const dialog = ref(false)
const resetting = ref(false)
const editing = ref(false)
const key = ref('')
const draft = ref('')
const entries = Object.entries(groups).flatMap(([category, items]) =>
  Object.entries(items).map(([id, name]) => ({ id, name, category })))
const selection = computed(() => entries.find(item => item.id === key.value))
const limit = computed(() => ['agentPlanPrompt', 'agentAnswerPrompt'].includes(key.value) ? 3000 : 8000)
function value(data: PromptSettings | undefined, id: string) {
  const content = data?.templates?.[id] ?? data?.[id as keyof PromptSettings]
  return typeof content === 'string' ? content : ''
}
const filtered = computed(() => entries.filter(item => (group.value === '全部' || item.category === group.value)
  && [item.id, item.name, item.category, value(settings.value, item.id)].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())))
const variables = computed(() => value(defaults.value, key.value).match(/\{\{[a-zA-Z]+\}\}/g) ?? [])
const valid = computed(() => (draft.value.trim() || ['ragPrompt','expiredPrompt','toolPrompt'].includes(key.value))
  && draft.value.length <= limit.value && variables.value.every(v => draft.value.includes(v)))
function show(id: string, edit: boolean) {
  key.value = id
  draft.value = value(settings.value, id)
  editing.value = edit
  dialog.value = true
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    const [current, initial] = await Promise.all([promptApi.settings(), promptApi.defaults()])
    settings.value = current
    defaults.value = initial
  } catch (e) { error.value = e instanceof Error ? e.message : '加载失败' }
  finally { loading.value = false }
}
async function save(reset = false) {
  if (!canUpdate.value || saving.value || (!reset && !valid.value)) return
  saving.value = true
  try {
    const patch = { [key.value]: draft.value.trim() }
    settings.value = reset ? await promptApi.reset() : await promptApi.update(
      Object.hasOwn(defaults.value?.templates ?? {}, key.value) ? { templates: patch } : patch)
    dialog.value = false
    resetting.value = false
    toast.success(reset ? '已恢复全部默认提示词' : '提示词已保存')
  } catch (e) { toast.error(e instanceof Error ? e.message : '保存失败') }
  finally { saving.value = false }
}
onMounted(load)
</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 md:p-6">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="flex items-center gap-2 text-xl font-semibold"><IconTextCaption class="size-5" />提示词配置</h1>
        <p class="mt-1 text-xs text-muted-foreground">共 {{ entries.length }} 项<span v-if="settings?.updatedAt"> · 更新于 {{ settings.updatedAt }}</span></p>
      </div>
      <div class="flex gap-2">
        <Button variant="outline" size="sm" :disabled="loading" @click="load"><IconRefresh />刷新</Button>
        <Button v-if="canUpdate" variant="outline" size="sm" :disabled="loading || !settings" @click="resetting = true"><IconArrowBackUp />恢复全部默认</Button>
      </div>
    </header>
    <div class="relative">
      <IconSearch class="absolute top-2.5 left-3 size-4 text-muted-foreground" />
      <Input v-model="query" type="search" class="pl-9" placeholder="搜索名称、工具或提示词内容" />
    </div>
    <nav class="flex flex-wrap gap-1" aria-label="提示词分类">
      <Button v-for="name in ['全部', ...Object.keys(groups)]" :key="name" size="sm" :variant="group === name ? 'secondary' : 'ghost'"
        :aria-pressed="group === name" @click="group = name">{{ name }}</Button>
    </nav>
    <Spinner v-if="loading" class="mx-auto my-8" />
    <p v-else-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
    <p v-else-if="!filtered.length" class="py-12 text-center text-sm text-muted-foreground">没有匹配的提示词</p>
    <template v-else>
      <template v-for="name in Object.keys(groups)" :key="name">
        <section v-if="filtered.some(item => item.category === name)" class="space-y-2">
          <h2 class="text-sm font-medium text-muted-foreground">{{ name }}</h2>
          <div class="divide-y overflow-hidden rounded-xl border bg-card">
            <div v-for="item in filtered.filter(i => i.category === name)" :key="item.id" class="flex items-center gap-2 px-4 py-3">
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {{ item.name }}
                  <Badge v-if="value(settings, item.id) !== value(defaults, item.id)" variant="secondary">已修改</Badge>
                </div>
                <p class="mt-1 truncate text-xs text-muted-foreground" data-i18n-skip>{{ value(settings, item.id) || '未配置' }}</p>
              </div>
              <Button variant="ghost" size="sm" :aria-label="'预览' + item.name" @click="show(item.id, false)"><IconEye />预览</Button>
              <Button v-if="canUpdate" variant="outline" size="sm" :aria-label="'编辑' + item.name" @click="show(item.id, true)"><IconPencil />编辑</Button>
            </div>
          </div>
        </section>
      </template>
    </template>

    <Dialog v-model:open="dialog">
      <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{{ selection?.name }}</DialogTitle>
          <DialogDescription>{{ selection?.category }} · {{ editing ? '编辑' : '预览' }} · {{ key }}</DialogDescription>
        </DialogHeader>
        <p v-if="variables.length" class="text-xs text-muted-foreground">需保留变量 <code>{{ variables.join('　') }}</code></p>
        <Textarea v-if="editing" v-model="draft" :maxlength="limit" class="h-[42dvh] min-h-44 resize-y font-mono text-sm" :aria-label="selection?.name" />
        <pre v-else class="max-h-[50dvh] min-w-0 select-text overflow-y-auto rounded-lg bg-muted p-4 text-sm leading-6 whitespace-pre-wrap break-words" data-i18n-skip>{{ draft || '未配置' }}</pre>
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{{ draft.length }} / {{ limit }}</span>
          <Button v-if="editing" variant="ghost" size="sm" @click="draft = value(defaults, key)">填入默认内容</Button>
        </div>
        <DialogFooter>
          <Button variant="outline" :disabled="saving" @click="dialog = false">{{ editing ? '取消' : '关闭' }}</Button>
          <Button v-if="editing" :disabled="saving || !valid || draft === value(settings, key)" @click="save()"><Spinner v-if="saving" />保存</Button>
          <Button v-else-if="canUpdate" @click="editing = true">编辑</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog v-model:open="resetting">
      <DialogContent class="sm:max-w-sm">
        <DialogHeader><DialogTitle>恢复全部默认提示词？</DialogTitle><DialogDescription>所有分类中的自定义内容都会被覆盖。</DialogDescription></DialogHeader>
        <DialogFooter>
          <Button variant="outline" :disabled="saving" @click="resetting = false">取消</Button>
          <Button variant="destructive" :disabled="saving" @click="save(true)">确认恢复</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
