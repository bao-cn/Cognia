<script setup lang="ts">
import { resourceUrl } from '@/lib/api-base'
import { onMounted, ref, watch } from 'vue'

const props = withDefaults(defineProps<{ value: string; size?: number }>(), { size: 188 })
const host = ref<HTMLDivElement | null>(null)
let loading: Promise<void> | null = null

function loadScript(): Promise<void> {
  if ((window as any).qrcode) return Promise.resolve()
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = resourceUrl('/vendor/qrcode.js')
      script.onload = () => resolve()
      script.onerror = () => reject(new Error('二维码组件加载失败'))
      document.head.appendChild(script)
    })
  }
  return loading
}

async function render(): Promise<void> {
  if (!props.value || !host.value) return
  await loadScript()
  const factory = (window as any).qrcode
  if (!factory) return
  const qr = factory(0, 'M')
  qr.addData(props.value)
  qr.make()
  // Keep an integer module pitch and a four-module quiet zone on every side.
  const cells = qr.getModuleCount()
  const pitch = Math.max(1, Math.floor(props.size / (cells + 8)))
  host.value.style.padding = ((props.size - cells * pitch) / 2) + 'px'
  host.value.innerHTML = qr.createSvgTag({ cellSize: pitch, margin: 0, scalable: true })
}

onMounted(render)
watch(() => props.value, render)
</script>

<template>
  <div ref="host" class="qr-host rounded-xl bg-white p-3" :style="{ width: `${size}px`, height: `${size}px` }" />
</template>

<style scoped>
.qr-host :deep(svg) {
  shape-rendering: crispEdges;
  display: block;
  width: 100%;
  height: 100%;
}
</style>
