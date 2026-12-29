<script setup lang="ts">
import type { ElementNode } from '@comark/vue'
import type { Ref } from 'vue'
import { createMermaidRuntime } from '@stream-markdown/mermaid'
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue'
import { showImage } from '@/lib/image-preview'
import { diagramPng, diagramUrl } from '@/lib/mermaid-image'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { useConfigStore } from '@/stores/config'
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
  CodeBlockToken,
  useHighlightedCode,
} from '@/components/ui/code-block'

const props = defineProps<{
  language?: string
  __node?: ElementNode // ['pre', attrs, ['code', attrs, text]]
}>()

const code = computed(() => {
  const child = props.__node?.[2]
  return Array.isArray(child) && typeof child[2] === 'string' ? child[2] : ''
})

// True while the closing fence has not arrived yet.
const openFence = inject<Ref<string | null> | null>(
  'markdown-open-fence',
  null,
)

const incomplete = computed(
  () => openFence?.value?.trimEnd() === code.value.trimEnd(),
)

const lines = useHighlightedCode(code, () => props.language ?? '')

const isMermaid = computed(() => props.language?.trim().toLowerCase() === 'mermaid')
const configStore = useConfigStore()
const mermaidRuntime = createMermaidRuntime({
  theme: () => ['neutral', 'dark'],
  isDark: () => configStore.actualTheme === 'dark',
  config: { securityLevel: 'strict' },
})
const imageUrl = ref('')
const mode = ref<'preview'|'source'>('preview')
const activeMode = computed(() => imageUrl.value ? mode.value : 'source')
const copyDiagram = () => diagramPng(imageUrl.value, configStore.actualTheme === 'dark')
const mermaidError = ref('')
let renderSequence = 0
let disposed = false

async function renderMermaid() {
  const sequence = ++renderSequence
  imageUrl.value = ''
  mermaidError.value = ''
  if (!isMermaid.value || !code.value.trim() || incomplete.value) return
  try {
    const result = await mermaidRuntime.render(code.value)
    if (disposed || sequence !== renderSequence)
      return
    if (result.valid && result.svg) {
      imageUrl.value = diagramUrl(result.svg)
      mermaidError.value = ''
    } else {
      imageUrl.value = ''
      mermaidError.value = result.error || 'Mermaid 图表语法错误'
    }
  } catch (error) {
    if (disposed || sequence !== renderSequence)
      return
    imageUrl.value = ''
    mermaidError.value = error instanceof Error ? error.message : 'Mermaid 图表渲染失败'
  }
}

watch(
  [code, isMermaid, incomplete, () => configStore.actualTheme],
  () => void renderMermaid(),
  { immediate: true },
)

onBeforeUnmount(() => {
  disposed = true
})
</script>

<template>
  <Tabs v-if="isMermaid" :model-value="activeMode" class="min-w-0" data-mermaid
    @update:model-value="v => { mode = v === 'source' ? 'source' : 'preview' }">
    <CodeBlock>
      <CodeBlockHeader class="border-b py-2">
        <CodeBlockTitle>Mermaid</CodeBlockTitle>
        <CodeBlockActions class="gap-2">
          <TabsList class="h-7" aria-label="Mermaid 显示方式">
            <TabsTrigger value="preview" :disabled="!imageUrl" class="px-2 text-xs">预览</TabsTrigger>
            <TabsTrigger value="source" class="px-2 text-xs">源码</TabsTrigger>
          </TabsList>
          <CodeBlockCopyButton :key="activeMode" :value="code" :disabled="incomplete"
            :image="activeMode === 'preview' ? copyDiagram : undefined"
            :label="activeMode === 'preview' ? '复制图片' : '复制源码'" />
        </CodeBlockActions>
      </CodeBlockHeader>
      <TabsContent value="preview" class="min-w-0">
        <button type="button" class="mermaid-diagram flex w-full cursor-zoom-in justify-center p-4"
          aria-label="放大 Mermaid 图表" @click="showImage(imageUrl, 'Mermaid 图表')">
          <img v-if="imageUrl" :src="imageUrl" alt="Mermaid 图表" class="m-0 h-auto max-w-full" draggable="false"
            @error="imageUrl = ''; mermaidError = '图表加载失败，请查看源码'" />
        </button>
      </TabsContent>
      <TabsContent value="source" class="min-w-0" data-i18n-skip>
        <p v-if="mermaidError" class="px-3 pt-3 text-xs text-destructive">{{ mermaidError }}</p>
        <CodeBlockContent>
          <CodeBlockLine v-for="(line, index) in lines" :key="index">
            <CodeBlockToken v-for="(token, i) in line" :key="i" :token="token" />
          </CodeBlockLine>
        </CodeBlockContent>
      </TabsContent>
    </CodeBlock>
  </Tabs>
  <CodeBlock v-else>
    <CodeBlockHeader>
      <CodeBlockTitle>{{ language || 'text' }}</CodeBlockTitle>
      <CodeBlockActions>
        <CodeBlockCopyButton :value="code" :disabled="incomplete" />
      </CodeBlockActions>
    </CodeBlockHeader>
    <CodeBlockContent>
      <CodeBlockLine v-for="(line, index) in lines" :key="index">
        <CodeBlockToken v-for="(token, i) in line" :key="i" :token="token" />
      </CodeBlockLine>
    </CodeBlockContent>
  </CodeBlock>
</template>
