<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { IconBooks, IconExternalLink, IconRefresh } from '@tabler/icons-vue'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'

const CONSOLE_PATH = '/s3-console/'
const iframe = ref<HTMLIFrameElement | null>(null)
const loading = ref(true)
const failed = ref(false)

function reload() {
  loading.value = true
  failed.value = false
  if (iframe.value) {
    iframe.value.src = `${CONSOLE_PATH}?t=${Date.now()}`
  }
}

function openInNewWindow() {
  window.open(CONSOLE_PATH, '_blank', 'noopener,noreferrer')
}

onMounted(() => {
  window.setTimeout(() => { if (loading.value) loading.value = false }, 8000)
})
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-4 p-4 md:p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex flex-col gap-1">
        <h1 class="flex items-center gap-2 text-xl font-semibold">
          <IconBooks class="size-5 text-muted-foreground" />
          知识库列表
        </h1>
        <p class="text-sm text-muted-foreground">
          对象存储控制台通过服务端内网转发展示，不会暴露 S3 管理端口。
        </p>
      </div>
      <div class="flex items-center gap-2">
        <Button variant="outline" size="sm" @click="reload">
          <IconRefresh class="mr-1.5 size-4" />
          刷新
        </Button>
        <Button variant="outline" size="sm" @click="openInNewWindow">
          <IconExternalLink class="mr-1.5 size-4" />
          新窗口
        </Button>
      </div>
    </div>

    <div class="relative min-h-[560px] flex-1 overflow-hidden rounded-xl border bg-card">
      <div v-if="loading && !failed" class="absolute inset-0 z-10 flex items-center justify-center bg-card">
        <Spinner class="size-6" />
      </div>
      <div v-if="failed" class="flex h-[560px] flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        <p>对象存储控制台暂时无法加载，请检查 S3 服务状态。</p>
        <Button variant="outline" size="sm" @click="reload">重新加载</Button>
      </div>
      <iframe
        v-show="!failed"
        ref="iframe"
        :src="CONSOLE_PATH"
        title="S3 对象存储控制台"
        class="h-[calc(100vh-220px)] min-h-[560px] w-full border-0"
        @load="loading = false"
        @error="failed = true"
      />
    </div>
  </div>
</template>
