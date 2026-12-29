<template>
  <div class="flex flex-col gap-4 p-4 md:p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex flex-col gap-1">
        <h1 class="flex items-center gap-2 text-xl font-semibold">
          <IconFilter class="size-5 text-muted-foreground" />
          检索参数配置
        </h1>
        <p class="text-sm text-muted-foreground">
          配置聊天默认模型、向量模型、重排模型与切片/召回参数。修改后新上传文档立即生效。
        </p>
      </div>
      <div class="flex items-center gap-2">
        <Badge v-if="settings.updatedAt" variant="outline" class="h-8 px-3">更新于 {{ settings.updatedAt }}</Badge>
        <Button variant="outline" size="sm" :disabled="loading" @click="loadAll">
          <IconRefresh class="mr-1 size-4" />重新加载
        </Button>
        <Button v-if="canUpdate" :disabled="saving || !isDirty" @click="save">
          <Spinner v-if="saving" class="mr-2" />保存设置
        </Button>
      </div>
    </div>

    <Alert v-if="!canUpdate" variant="destructive">
      <IconAlertTriangle class="size-4" />
      <AlertDescription>当前账户只有查看权限，无法修改检索参数。</AlertDescription>
    </Alert>
    <Alert v-if="error" variant="destructive">
      <IconAlertTriangle class="size-4" />
      <AlertDescription>{{ error }}</AlertDescription>
    </Alert>

    <div v-if="loading" class="flex h-64 items-center justify-center rounded-xl border">
      <Spinner class="size-6" />
    </div>

    <form v-else @submit.prevent="save">
      <fieldset :disabled="!canUpdate" class="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
        <section class="rounded-xl border bg-card">
          <header class="flex flex-col gap-1 border-b px-4 py-3">
            <h2 class="text-sm font-semibold">模型选择</h2>
            <p class="text-xs text-muted-foreground">聊天模型对用户不可见时，这里仍可作为默认模型使用。</p>
          </header>
          <div class="grid gap-4 p-4 md:grid-cols-2">
            <div class="grid gap-2">
              <Label for="chat-model">默认聊天模型</Label>
              <Select v-model="form.chatModelId">
                <SelectTrigger id="chat-model" class="w-full"><SelectValue placeholder="选择聊天模型" /></SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="model in chatModels" :key="model.id" :value="String(model.id)">
                    {{ model.providerName }} · {{ model.displayName || model.modelId }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div class="grid gap-2">
              <Label for="embedding-model">向量模型</Label>
              <Select v-model="form.embeddingModelId">
                <SelectTrigger id="embedding-model" class="w-full"><SelectValue placeholder="选择向量模型" /></SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="model in embeddingModels" :key="model.id" :value="String(model.id)">
                    {{ model.providerName }} · {{ model.displayName || model.modelId }}
                  </SelectItem>
                </SelectContent>
              </Select>
              <p class="text-xs text-muted-foreground">
                切换前会校验模型输出维度；只有与当前知识库一致的维度才允许切换。
              </p>
            </div>
          </div>
        </section>

        <section class="rounded-xl border bg-card">
          <header class="flex flex-col gap-1 border-b px-4 py-3">
            <h2 class="text-sm font-semibold">重排</h2>
            <p class="text-xs text-muted-foreground">向量召回 top_k → 重排 → 取 top_n → 拼接提示词。</p>
          </header>
          <div class="flex flex-col divide-y">
            <SettingSwitchRow title="启用重排模型" description="关闭时直接使用向量相似度排序"
              :model-value="form.rerankEnabled" @update:model-value="form.rerankEnabled = $event" />
            <div class="grid gap-2 p-4 md:grid-cols-2">
              <div class="grid gap-2">
                <Label for="rerank-model">重排模型</Label>
                <Select v-model="form.rerankModelId">
                  <SelectTrigger id="rerank-model" class="w-full"><SelectValue placeholder="选择重排模型" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem v-for="model in rerankModels" :key="model.id" :value="String(model.id)">
                      {{ model.providerName }} · {{ model.displayName || model.modelId }}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        </section>

        <section class="rounded-xl border bg-card">
          <header class="flex flex-col gap-1 border-b px-4 py-3">
            <h2 class="text-sm font-semibold">切片与召回</h2>
            <p class="text-xs text-muted-foreground">分段设置用于文档处理；召回参数用于聊天检索。</p>
          </header>
          <div class="grid gap-4 p-4 md:grid-cols-2">
            <div class="grid gap-2">
              <Label for="chunk-size">chunk_size</Label>
              <Input id="chunk-size" v-model.number="form.chunkSize" type="number" min="100" max="8000" />
              <p class="text-xs text-muted-foreground">目标片长为 100–8000 字符。优先按章节和段落切分，完整表格行、公式和代码块可超过目标片长。</p>
            </div>
            <div class="grid gap-2">
              <Label for="chunk-overlap">chunk_overlap</Label>
              <Input id="chunk-overlap" v-model.number="form.chunkOverlap" type="number" min="0" max="2000" />
              <p class="text-xs text-muted-foreground">固定窗口降级时的重叠字符数，必须小于 chunk_size。</p>
            </div>
            <div class="grid gap-2">
              <Label for="top-k">向量召回 top_k</Label>
              <Input id="top-k" v-model.number="form.retrievalTopK" type="number" min="1" max="100" />
            </div>
            <div class="grid gap-2">
              <Label for="top-n">重排后 top_n</Label>
              <Input id="top-n" v-model.number="form.retrievalTopN" type="number" min="1" max="50" />
            </div>
          </div>
        </section>

        <section class="rounded-xl border bg-card">
          <header class="flex flex-col gap-1 border-b px-4 py-3">
            <h2 class="text-sm font-semibold">上下文窗口与压缩</h2>
            <p class="text-xs text-muted-foreground">按模型最大上下文长度维护滑动窗口；达到阈值时先压缩历史对话再回答。</p>
          </header>
          <div class="border-b px-4 py-3">
            <SettingSwitchRow title="使用 LLM 生成对话标题" description="首轮回答完成后由聊天模型生成简短标题；关闭后使用用户首条消息截断"
              :model-value="form.titleGenerationEnabled" @update:model-value="form.titleGenerationEnabled = $event" />
          </div>
          <div class="grid gap-4 p-4 md:grid-cols-2">
            <div class="grid gap-2">
              <Label for="compression-threshold">压缩触发阈值（%）</Label>
              <Input id="compression-threshold" v-model.number="form.contextCompressionThreshold" type="number" min="50" max="95" />
              <p class="text-xs text-muted-foreground">上下文占用达到模型窗口的该比例时触发压缩，默认 80%。</p>
            </div>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
            <p class="text-xs text-muted-foreground">压缩提示词已移至提示词配置。</p>
            <Button type="button" variant="outline" size="sm" @click="goPromptConfig">
              <IconEdit class="size-4" />
              调整压缩提示词
            </Button>
          </div>
        </section>

        <section class="rounded-xl border bg-card">
          <header class="flex flex-col gap-1 border-b px-4 py-3">
            <h2 class="text-sm font-semibold">图片理解与向量化</h2>
            <p class="text-xs text-muted-foreground">开启后，独立图片、文档内嵌图片和 PDF 含图页会发送给所选模型生成描述，再与 OCR 文字一起向量化。同时关闭视觉向量后独立图片仅保存，文档仍可使用本地 OCR，扫描页可回退到视觉模型识字。</p>
          </header>
          <div class="flex flex-col gap-4 p-4">
            <SettingSwitchRow title="允许图片生成描述并向量化" description="需要配置支持图片输入的聊天模型"
              :model-value="form.imageEmbeddingEnabled" @update:model-value="form.imageEmbeddingEnabled = $event" />
            <div class="grid gap-2 md:max-w-md">
              <Label for="image-caption-model">图生文模型</Label>
              <Select v-model="form.imageCaptionModelId" :disabled="!form.imageEmbeddingEnabled">
                <SelectTrigger id="image-caption-model" class="w-full"><SelectValue placeholder="选择支持图片输入的聊天模型" /></SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="model in chatModels.filter(item => item.supportsVision)" :key="model.id" :value="String(model.id)">
                    {{ model.providerName }} · {{ model.displayName || model.modelId }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
            <p class="text-xs text-muted-foreground">图生文提示词已移至提示词配置。</p>
            <Button type="button" variant="outline" size="sm" @click="goPromptConfig">
              <IconEdit class="size-4" />
              调整图生文提示词
            </Button>
          </div>
        </section>

        <section class="rounded-xl border bg-card">
          <header class="flex flex-col gap-1 border-b px-4 py-3">
            <h2 class="text-sm font-semibold">视觉向量检索</h2>
            <p class="text-xs text-muted-foreground">图片和文字分别召回，再按排名融合。启用或切换模型后，可在频道处理记录中补建存量索引。</p>
          </header>
          <div class="flex flex-col gap-4 p-4">
            <SettingSwitchRow title="启用独立视觉索引" description="向视觉向量服务发送文档图片、含图或少文字的 PDF 整页，以及频道提问或首张查询图片。频道问答跳过文本缓存。"
              :model-value="form.visualEmbeddingEnabled" @update:model-value="form.visualEmbeddingEnabled = $event" />
            <template v-if="form.visualEmbeddingEnabled">
              <div class="grid gap-2 md:max-w-md">
                <Label for="visual-model">视觉向量模型</Label>
                <Select v-model="form.visualEmbeddingModelId" :disabled="!visualModels.length">
                  <SelectTrigger id="visual-model" class="w-full"><SelectValue placeholder="选择图文对齐模型" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem v-for="model in visualModels" :key="model.id" :value="String(model.id)">
                      {{ model.providerName }} · {{ model.displayName || model.modelId }} · {{ model.dimension }} 维
                    </SelectItem>
                  </SelectContent>
                </Select>
                <p v-if="!visualModels.length" class="text-xs text-muted-foreground">请在模型配置中添加并启用视觉向量模型。</p>
              </div>
              <SettingSwitchRow title="将召回图片发送给聊天模型" description="仅发送给支持图片的聊天模型，每次最多 3 张。关闭后仅传递文字和来源。"
                :model-value="form.visualContextEnabled" @update:model-value="form.visualContextEnabled = $event" />
            </template>
          </div>
        </section>

        <section class="rounded-xl border bg-card">
          <header class="flex flex-col gap-1 border-b px-4 py-3">
            <h2 class="text-sm font-semibold">两层检索缓存</h2>
            <p class="text-xs text-muted-foreground">先查语义缓存，再查检索缓存，最后执行实时检索与生成；缓存更新不会阻塞回答。</p>
          </header>
          <div class="flex flex-col divide-y">
            <SettingSwitchRow title="启用语义缓存" description="按 query embedding 相似度直接复用历史回答；知识库变更不局部失效"
              :model-value="form.semanticCacheEnabled" @update:model-value="form.semanticCacheEnabled = $event" />
            <SettingSwitchRow title="启用检索缓存" description="按归一化 query 哈希复用召回片段，跳过 embedding 与向量检索"
              :model-value="form.retrievalCacheEnabled" @update:model-value="form.retrievalCacheEnabled = $event" />
          </div>
          <div class="grid gap-4 border-t p-4 md:grid-cols-2">
            <div class="grid gap-2">
              <Label for="semantic-threshold">语义命中相似度</Label>
              <Input id="semantic-threshold" v-model.number="form.semanticCacheThreshold" type="number" min="0.5" max="0.999" step="0.01" />
              <p class="text-xs text-muted-foreground">0.92 表示余弦相似度至少 92% 才命中。</p>
            </div>
            <div class="grid gap-2">
              <Label for="semantic-ttl">语义缓存 TTL（分钟）</Label>
              <Input id="semantic-ttl" v-model.number="form.semanticCacheTtlMinutes" type="number" min="1" max="10080" />
            </div>
            <div class="grid gap-2">
              <Label for="semantic-max">语义缓存最大条数</Label>
              <Input id="semantic-max" v-model.number="form.semanticCacheMaxEntries" type="number" min="10" max="10000" />
            </div>
            <div class="grid gap-2">
              <Label for="retrieval-ttl">检索缓存 TTL（分钟）</Label>
              <Input id="retrieval-ttl" v-model.number="form.retrievalCacheTtlMinutes" type="number" min="1" max="10080" />
            </div>
            <div class="grid gap-2">
              <Label for="retrieval-max">检索缓存最大条数</Label>
              <Input id="retrieval-max" v-model.number="form.retrievalCacheMaxEntries" type="number" min="10" max="10000" />
            </div>
          </div>
        </section>

        <section class="rounded-xl border bg-card">
          <header class="flex flex-col gap-1 border-b px-4 py-3">
            <h2 class="text-sm font-semibold">网页工具</h2>
            <p class="text-xs text-muted-foreground">
              web_search / web_fetch 使用 OpenAI function calling 协议；搜索端点与密钥由工具配置统一维护。
            </p>
          </header>
          <div class="flex flex-col divide-y">
            <SettingSwitchRow title="联网搜索总开关" description="关闭后所有用户和频道都无法调用 web_search / web_fetch"
              :model-value="form.webSearchEnabled" @update:model-value="form.webSearchEnabled = $event" />
            <SettingSwitchRow title="允许用户自由控制联网搜索" description="关闭时由频道与总开关决定，用户不能自行切换"
              :model-value="form.allowUserWebSearch" @update:model-value="form.allowUserWebSearch = $event" />
          </div>
          <div class="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
            <p class="text-xs text-muted-foreground">搜索端点与密钥已移至工具配置。</p>
            <Button type="button" variant="outline" size="sm" @click="goToolConfig">
              <IconSettings class="size-4" />
              前往工具配置
            </Button>
          </div>
        </section>
      </fieldset>
    </form>

    <Dialog v-model:open="dimensionOpen">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>向量维度不兼容</DialogTitle>
          <DialogDescription>{{ dimensionMessage }}</DialogDescription>
        </DialogHeader>
        <div class="rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
          当前知识库维度：{{ dimensionCheck?.currentDimension }}；目标模型维度：{{ dimensionCheck?.modelDimension ?? '未配置' }}。
          为保证已有切片和检索索引可用，系统不允许切换到不同维度的模型。
        </div>
        <DialogFooter>
          <Button type="button" @click="dimensionOpen = false">知道了</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import {
  IconAlertTriangle, IconEdit, IconFilter, IconRefresh, IconSettings,
} from '@tabler/icons-vue'
import { modelApi, ragApi } from '@/api'
import { useUserStore } from '@/stores/user'
import type { ModelConfig, RagSettings, UpdateRagSettingsPayload } from '@/types/api'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import SettingSwitchRow from '@/components/console/SettingSwitchRow.vue'

const router = useRouter()
const userStore = useUserStore()
const canUpdate = computed(() => userStore.hasPermission('rag:update') || userStore.hasPermission('settings:update'))

function goPromptConfig() {
  void router.push('/console/system/prompt')
}

function goToolConfig() {
  void router.push('/console/system/tool')
}

const loading = ref(true)
const dimensionOpen = ref(false)
const dimensionMessage = ref('')
const dimensionCheck = ref<{ currentDimension: number; modelDimension?: number } | null>(null)
const saving = ref(false)
const error = ref('')
const settings = reactive<RagSettings>({
  chatModelId: undefined, embeddingModelId: undefined, rerankEnabled: false, rerankModelId: undefined,
  chunkSize: 1200, chunkOverlap: 120, retrievalTopK: 20, retrievalTopN: 5,
  webSearchEnabled: true, allowUserWebSearch: true,
  semanticCacheEnabled: true, retrievalCacheEnabled: true, semanticCacheThreshold: 0.92,
  semanticCacheTtlMinutes: 60, semanticCacheMaxEntries: 500,
  retrievalCacheTtlMinutes: 1440, retrievalCacheMaxEntries: 1000, titleGenerationEnabled: true,
  contextCompressionThreshold: 80, imageEmbeddingEnabled: false, imageCaptionModelId: undefined,
})
const form = reactive({
  chatModelId: '', embeddingModelId: '', rerankEnabled: false, rerankModelId: '',
  chunkSize: 1200, chunkOverlap: 120, retrievalTopK: 20, retrievalTopN: 5,
  webSearchEnabled: true, allowUserWebSearch: true,
  semanticCacheEnabled: true, retrievalCacheEnabled: true, semanticCacheThreshold: 0.92,
  semanticCacheTtlMinutes: 60, semanticCacheMaxEntries: 500,
  retrievalCacheTtlMinutes: 1440, retrievalCacheMaxEntries: 1000, titleGenerationEnabled: true,
  contextCompressionThreshold: 80, imageEmbeddingEnabled: false, imageCaptionModelId: '',
  visualEmbeddingEnabled: false, visualEmbeddingModelId: '', visualContextEnabled: false,
})
const models = ref<ModelConfig[]>([])
const snapshot = ref('')

const chatModels = computed(() => models.value.filter(item => item.modelType === 'CHAT' && item.enabled))
const embeddingModels = computed(() => models.value.filter(item => item.modelType === 'EMBEDDING' && item.enabled))
const visualModels = computed(() => models.value.filter(item => item.modelType === 'VISUAL_EMBEDDING' && item.enabled))
const rerankModels = computed(() => models.value.filter(item => item.modelType === 'RERANK' && item.enabled))
const isDirty = computed(() => JSON.stringify(buildPayload()) !== snapshot.value)

function apply(value: RagSettings) {
  Object.assign(settings, value)
  form.chatModelId = value.chatModelId ? String(value.chatModelId) : ''
  form.embeddingModelId = value.embeddingModelId ? String(value.embeddingModelId) : ''
  form.rerankEnabled = value.rerankEnabled
  form.rerankModelId = value.rerankModelId ? String(value.rerankModelId) : ''
  form.chunkSize = value.chunkSize
  form.chunkOverlap = value.chunkOverlap
  form.retrievalTopK = value.retrievalTopK
  form.retrievalTopN = value.retrievalTopN
  form.webSearchEnabled = value.webSearchEnabled ?? true
  form.allowUserWebSearch = value.allowUserWebSearch ?? true
  form.semanticCacheEnabled = value.semanticCacheEnabled ?? true
  form.retrievalCacheEnabled = value.retrievalCacheEnabled ?? true
  form.semanticCacheThreshold = value.semanticCacheThreshold ?? 0.92
  form.semanticCacheTtlMinutes = value.semanticCacheTtlMinutes ?? 60
  form.semanticCacheMaxEntries = value.semanticCacheMaxEntries ?? 500
  form.retrievalCacheTtlMinutes = value.retrievalCacheTtlMinutes ?? 1440
  form.retrievalCacheMaxEntries = value.retrievalCacheMaxEntries ?? 1000
  form.titleGenerationEnabled = value.titleGenerationEnabled ?? true
  form.contextCompressionThreshold = value.contextCompressionThreshold ?? 80
  form.visualEmbeddingEnabled = value.visualEmbeddingEnabled ?? false
  form.visualEmbeddingModelId = value.visualEmbeddingModelId ? String(value.visualEmbeddingModelId) : ''
  form.visualContextEnabled = value.visualContextEnabled ?? false
  form.imageEmbeddingEnabled = value.imageEmbeddingEnabled ?? false
  form.imageCaptionModelId = value.imageCaptionModelId ? String(value.imageCaptionModelId) : ''
  snapshot.value = JSON.stringify(buildPayload())
}

function buildPayload(): UpdateRagSettingsPayload {
  return {
    chatModelId: form.chatModelId ? Number(form.chatModelId) : undefined,
    embeddingModelId: form.embeddingModelId ? Number(form.embeddingModelId) : undefined,
    rerankEnabled: form.rerankEnabled,
    rerankModelId: form.rerankModelId ? Number(form.rerankModelId) : undefined,
    chunkSize: form.chunkSize,
    chunkOverlap: form.chunkOverlap,
    retrievalTopK: form.retrievalTopK,
    retrievalTopN: form.retrievalTopN,
    webSearchEnabled: form.webSearchEnabled,
    allowUserWebSearch: form.allowUserWebSearch,
    semanticCacheEnabled: form.semanticCacheEnabled,
    retrievalCacheEnabled: form.retrievalCacheEnabled,
    semanticCacheThreshold: form.semanticCacheThreshold,
    semanticCacheTtlMinutes: form.semanticCacheTtlMinutes,
    semanticCacheMaxEntries: form.semanticCacheMaxEntries,
    retrievalCacheTtlMinutes: form.retrievalCacheTtlMinutes,
    retrievalCacheMaxEntries: form.retrievalCacheMaxEntries,
    titleGenerationEnabled: form.titleGenerationEnabled,
    contextCompressionThreshold: form.contextCompressionThreshold,
    visualEmbeddingEnabled: form.visualEmbeddingEnabled,
    visualEmbeddingModelId: form.visualEmbeddingEnabled ? Number(form.visualEmbeddingModelId) : undefined,
    visualContextEnabled: form.visualEmbeddingEnabled && form.visualContextEnabled,
    imageEmbeddingEnabled: form.imageEmbeddingEnabled,
    imageCaptionModelId: form.imageCaptionModelId ? Number(form.imageCaptionModelId) : undefined,
  }
}

async function loadAll() {
  loading.value = true
  error.value = ''
  try {
    const [value, list] = await Promise.all([ragApi.settings(), modelApi.configs()])
    models.value = list
    apply(value)
  } catch (err: any) {
    error.value = err?.message || '加载检索参数失败'
  } finally {
    loading.value = false
  }
}

async function save() {
  if (!form.embeddingModelId) {
    toast.error('请选择向量模型')
    return
  }
  if (form.visualEmbeddingEnabled && !visualModels.value.some(item => String(item.id) === form.visualEmbeddingModelId)) {
    toast.error('请选择已启用的视觉向量模型')
    return
  }
  if (form.rerankEnabled && !form.rerankModelId) {
    toast.error('启用重排后必须选择重排模型')
    return
  }
  if (form.chunkOverlap >= form.chunkSize) {
    toast.error('chunk_overlap 必须小于 chunk_size')
    return
  }
  if (form.retrievalTopN > form.retrievalTopK) {
    toast.error('top_n 不能大于 top_k')
    return
  }
  const selectedModelId = Number(form.embeddingModelId)
  if (selectedModelId) {
    try {
      const check = await ragApi.embeddingDimensionCheck(selectedModelId)
      if (!check.compatible) {
        dimensionCheck.value = check
        dimensionMessage.value = check.message
        dimensionOpen.value = true
        return
      }
    } catch (err: any) {
      toast.error(err?.message || '无法校验向量模型维度')
      return
    }
  }
  saving.value = true
  try {
    const updated = await ragApi.update(buildPayload())
    apply(updated)
    toast.success('检索参数已保存')
  } catch (err: any) {
    const message = err?.message || '保存失败'
    if (message.includes('维度')) {
      dimensionMessage.value = message
      dimensionOpen.value = true
    } else {
      toast.error(message)
    }
  } finally {
    saving.value = false
  }
}

onMounted(() => void loadAll())
</script>
