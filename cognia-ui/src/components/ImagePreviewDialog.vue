<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useElementSize } from '@vueuse/core'
import { MinusIcon, PlusIcon, RotateCcwIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { imagePreview } from '@/lib/image-preview'

const route = useRoute()
const viewport = ref<HTMLElement>()
const { width, height } = useElementSize(viewport)
const natural = ref({ width: 0, height: 0 })
const fit = computed(() => {
  if (!natural.value.width || !natural.value.height) return 0
  return Math.max(0, Math.min((width.value - 32) / natural.value.width, (height.value - 32) / natural.value.height))
})
const imageWidth = computed(() => natural.value.width * fit.value)
const imageHeight = computed(() => natural.value.height * fit.value)
function loaded(event: Event) {
  const img = event.currentTarget as HTMLImageElement
  natural.value = { width: img.naturalWidth, height: img.naturalHeight }
}
const zoom = ref(1)
const x = ref(0)
const y = ref(0)
const failed = ref(false)
const drag = ref<{ id:number, dx:number, dy:number }>()
const minZoom = 0.25
const maxZoom = 12
const limitX = computed(() => Math.max(0, (imageWidth.value * zoom.value - width.value) / 2))
const limitY = computed(() => Math.max(0, (imageHeight.value * zoom.value - height.value) / 2))
const movable = computed(() => limitX.value > 0 || limitY.value > 0)

function pan(left: number, top: number) {
  x.value = Math.max(-limitX.value, Math.min(limitX.value, left))
  y.value = Math.max(-limitY.value, Math.min(limitY.value, top))
}
function scaleTo(value: number, event?: MouseEvent) {
  const bounds = viewport.value?.getBoundingClientRect()
  if (!bounds || failed.value) return
  const anchorX = event ? event.clientX - bounds.left - bounds.width / 2 : 0
  const anchorY = event ? event.clientY - bounds.top - bounds.height / 2 : 0
  const next = Math.max(minZoom, Math.min(maxZoom, value))
  const ratio = next / zoom.value
  zoom.value = next
  pan(anchorX + (x.value - anchorX) * ratio, anchorY + (y.value - anchorY) * ratio)
}
function wheel(event: WheelEvent) {
  if (drag.value) return
  const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height.value : 1)
  scaleTo(zoom.value * Math.exp(-Math.max(-200, Math.min(200, delta)) * 0.0025), event)
}
function startDrag(event: PointerEvent) {
  if (!movable.value || event.button !== 0 || !event.isPrimary || drag.value) return
  viewport.value?.setPointerCapture(event.pointerId)
  drag.value = { id: event.pointerId, dx: event.clientX - x.value, dy: event.clientY - y.value }
}
function move(event: PointerEvent) {
  const current = drag.value
  if (current?.id === event.pointerId) pan(event.clientX - current.dx, event.clientY - current.dy)
}
function endDrag(event: PointerEvent) {
  if (drag.value?.id === event.pointerId) drag.value = undefined
}
function reset() {
  zoom.value = 1
  drag.value = undefined
  pan(0, 0)
}
function onKey(event: KeyboardEvent) {
  switch (event.key) {
    case '+': case '=': scaleTo(zoom.value * 1.25); break
    case '-': scaleTo(zoom.value / 1.25); break
    case '0': reset(); break
    case 'ArrowLeft': pan(x.value + 48, y.value); break
    case 'ArrowRight': pan(x.value - 48, y.value); break
    case 'ArrowUp': pan(x.value, y.value + 48); break
    case 'ArrowDown': pan(x.value, y.value - 48); break
    default: return
  }
  event.preventDefault()
  event.stopPropagation()
}
watch([limitX, limitY], () => pan(x.value, y.value))
watch(imagePreview, () => {
  failed.value = false
  natural.value = { width: 0, height: 0 }
  reset()
})
function close() { imagePreview.value = undefined }
watch(() => route.fullPath, close)
</script>

<template>
  <Dialog :open="!!imagePreview" @update:open="open => !open && close()">
    <DialogContent class="flex h-[90dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[94vw]" @keydown="onKey">
      <div class="flex h-12 shrink-0 items-center border-b px-4 pr-12">
        <DialogTitle class="truncate text-sm" data-i18n-skip>{{ imagePreview?.title || '图片预览' }}</DialogTitle>
        <DialogDescription class="sr-only">滚轮缩放，放大后按住左键拖动。双击切换放大与复位，按 Esc 关闭。</DialogDescription>
      </div>
      <div ref="viewport" data-image-viewport
        class="relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden bg-muted/30 select-none"
        :class="drag ? 'cursor-grabbing' : movable ? 'cursor-grab' : 'cursor-zoom-in'"
        @wheel.stop.prevent="wheel" @pointerdown="startDrag" @pointermove="move"
        @pointerup="endDrag" @pointercancel="endDrag" @lostpointercapture="endDrag"
        @dblclick.left="zoom === 1 ? scaleTo(2, $event) : reset()">
        <p v-if="failed" role="alert" class="text-sm text-muted-foreground">图片加载失败</p>
        <img v-else-if="imagePreview" @load="loaded" :src="imagePreview.url" :alt="imagePreview.title"
          draggable="false" class="pointer-events-none max-h-full max-w-full shrink-0"
          :style="{width: imageWidth + 'px', height: imageHeight + 'px', transform: 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + zoom + ')'}"
          @error="failed = true" />
      </div>
      <div class="flex h-12 shrink-0 items-center justify-center gap-1 border-t">
        <Button variant="ghost" size="icon-sm" aria-label="缩小" title="缩小 (-)" :disabled="failed || zoom <= minZoom" @click="scaleTo(zoom / 1.25)"><MinusIcon /></Button>
        <output class="w-16 text-center text-sm tabular-nums" data-image-zoom>{{ Math.round(zoom * 100) }}%</output>
        <Button variant="ghost" size="icon-sm" aria-label="放大" title="放大 (+)" :disabled="failed || zoom >= maxZoom" @click="scaleTo(zoom * 1.25)"><PlusIcon /></Button>
        <div class="mx-1 h-4 w-px bg-border" />
        <Button variant="ghost" size="icon-sm" aria-label="复位" title="复位 (0)" :disabled="zoom === 1" @click="reset"><RotateCcwIcon /></Button>
      </div>
    </DialogContent>
  </Dialog>
</template>
