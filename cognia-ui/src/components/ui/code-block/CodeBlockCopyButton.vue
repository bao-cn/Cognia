<script setup lang="ts">
import type { PrimitiveProps } from "reka-ui"

import type { HTMLAttributes } from "vue"
import type { ButtonVariants } from '@/components/ui/button'
import { IconCheck, IconCopy } from '@tabler/icons-vue'
import { useClipboard, useTimeoutFn } from "@vueuse/core"
import { computed, ref } from "vue"
import { toast } from 'vue-sonner'
import { cn } from "cn"
import { Button } from '@/components/ui/button'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<PrimitiveProps & {
  value: string
  image?: () => Promise<Blob>
  label?: string
  variant?: ButtonVariants["variant"]
  size?: ButtonVariants["size"]
  class?: HTMLAttributes["class"]
}>(), {
  as: "button",
  variant: "ghost",
  size: "icon-xs",
})

const { copy, copied: textCopied } = useClipboard({ copiedDuring: 2000, legacy: true })
const imageCopied = ref(false)
const busy = ref(false)
const copied = computed(() => props.image ? imageCopied.value : textCopied.value)
const { start } = useTimeoutFn(() => { imageCopied.value = false }, 2000, { immediate: false })

async function copyValue() {
  if (busy.value) return
  busy.value = true
  try {
    if (props.image) {
      if (!navigator.clipboard?.write || !window.ClipboardItem) {
        toast.error('当前环境不支持复制图片，请使用客户端或 HTTPS 页面')
        return
      }
      // Initiate clipboard access in the click gesture, before rasterization.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': props.image() })])
      imageCopied.value = true
      start()
    } else {
      await copy(props.value)
    }
  } catch {
    toast.error(props.image ? '复制图片失败，请检查剪贴板权限' : '复制代码失败')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Button
    v-bind="$attrs"
    data-slot="code-block-copy-button"
    :data-copied="copied || undefined"
    :as="as"
    :as-child="asChild"
    :variant="variant"
    :size="size"
    :aria-label="copied ? '已复制' : label || 'Copy'"
    :title="label"
    :aria-busy="busy"
    :class="cn('', props.class)"
    @click="copyValue"
  >
    <IconCheck v-if="copied" />
    <IconCopy v-else />
  </Button>
  <span aria-live="polite" class="sr-only">{{ copied ? "Copied" : "" }}</span>
</template>
