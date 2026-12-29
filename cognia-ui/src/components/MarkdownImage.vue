<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import type { ElementNode } from '@comark/vue'
import { showImage } from '@/lib/image-preview'
import { resourceUrl } from '@/lib/api-base'
import { previewImage, supportsAgent, type Download } from '@/api/desktop-agent'

const props = defineProps<{ src?: string, alt?: string, __node?: ElementNode }>()
const outputs = inject<{account?: string, downloads?: Download[]}>('markdown-outputs', {})
const source = computed(() => {
  const attr = (props.__node?.[1] as Record<string, unknown> | undefined)?.src
  return props.src || (typeof attr === 'string' ? attr : '')
})
const local = computed(() => {
  const src = source.value
  if (!src || /^(?:https?:|data:|blob:|\/\/|\/api\/v1\/)/i.test(src)) return
  // The filename selects a card on this message only. No model-supplied path reaches the filesystem.
  let name = src.split(/[?#]/)[0]!.split(/[\\/]/).pop()!
  try { name = decodeURIComponent(name) } catch { return }
  const matches = outputs.downloads?.filter(file => file.name === name)
  return matches?.length === 1 ? matches[0] : undefined
})
const preview = ref('')
const error = ref('')
const url = computed(() => {
  if (local.value) return preview.value
  if (/^(?:file:|sandbox:|[a-z]:[\\/])/i.test(source.value)) return ''
  if (supportsAgent && outputs.account && !/^(?:https?:|data:|blob:|\/\/|\/api\/v1\/)/i.test(source.value)) return ''
  return resourceUrl(source.value)
})

watch([source, local, () => outputs.account], async ([,file,account], _, onCleanup) => {
  let cancelled = false
  onCleanup(() => { cancelled = true })
  preview.value = ''
  error.value = ''
  if (!file || !account) return
  if (file.missing) { error.value = '文件不存在，可能已被移动或删除'; return }
  try {
    const data = await previewImage(file.id,account)
    if (!cancelled && data) preview.value = data
  } catch {
    if (!cancelled) error.value = '图片暂时无法预览，请查看文件卡片'
  }
}, { immediate:true })
</script>

<template>
  <img v-if="url && !error" :src="url" :alt="alt || ''" loading="lazy"
    class="h-auto max-w-full cursor-zoom-in rounded-lg focus-visible:ring-2 focus-visible:ring-ring" tabindex="0" role="button"
    :aria-label="'预览 ' + (alt || local?.name || '图片')" @click.stop.prevent="showImage(url, alt || local?.name)"
    @keydown.enter.stop.prevent="showImage(url, alt || local?.name)" @keydown.space.stop.prevent="showImage(url, alt || local?.name)" @error="error = '图片加载失败'" />
  <span v-else-if="error || (!local && source)" class="text-sm text-muted-foreground">{{ error || alt || '本机图片不可用' }}</span>
</template>
