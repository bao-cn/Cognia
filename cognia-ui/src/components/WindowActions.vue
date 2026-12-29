<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch, watchEffect } from 'vue'
import { AppWindowIcon, MinusIcon, SquareIcon, XIcon } from '@lucide/vue'
import { desktopPlatform, windowControl } from '@/api/desktop-agent'
import { useDebugStore } from '@/stores/debug'
import { useUserStore } from '@/stores/user'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import TraceFab from './TraceFab.vue'
import NotificationBell from './NotificationBell.vue'

const user = useUserStore()
const debug = useDebugStore()
const canPreview = computed(() => !!desktopPlatform && (import.meta.env.DEV || (debug.isActive && user.isAdmin)))
const platforms = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' } as const
const actions = [
  { action: 'minimize', label: '最小化', icon: MinusIcon },
  { action: 'maximize', label: '最大化或还原', icon: SquareIcon },
  { action: 'close', label: '关闭', icon: XIcon },
] as const
const key = 'cognia:preview-platform'
const selection = ref(sessionStorage.getItem(key) || 'auto')
const preview = computed(() => canPreview.value && Object.hasOwn(platforms, selection.value)
  ? selection.value as keyof typeof platforms : undefined)
watch(selection, value => sessionStorage.setItem(key, value))
watch(canPreview, enabled => { if (!enabled) selection.value = 'auto' })

const root = document.documentElement
if (desktopPlatform) {
  watchEffect(() => {
    root.dataset.desktop = preview.value || desktopPlatform
    root.toggleAttribute('data-platform-preview', !!preview.value)
  })
}
onBeforeUnmount(() => {
  if (!desktopPlatform) return
  root.dataset.desktop = desktopPlatform
  root.removeAttribute('data-platform-preview')
})
</script>

<template>
  <div class="window-actions flex shrink-0 items-center gap-1">
    <TraceFab />
    <DropdownMenu v-if="canPreview">
      <DropdownMenuTrigger as-child>
        <Button type="button" size="icon" variant="ghost" class="size-8" aria-label="窗口样式" title="窗口样式">
          <AppWindowIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" class="w-48">
        <DropdownMenuLabel>窗口样式预览</DropdownMenuLabel>
        <DropdownMenuRadioGroup v-model="selection">
          <DropdownMenuRadioItem value="auto">跟随系统</DropdownMenuRadioItem>
          <DropdownMenuRadioItem v-for="(name, id) in platforms" :key="id" :value="id">{{ name }}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
    <NotificationBell />
    <Teleport v-if="preview" to="body">
      <div class="preview-controls fixed flex items-center" :data-style="preview" aria-label="预览窗口控制">
        <button v-for="item in actions" :key="item.action" type="button" :aria-label="item.label" :title="item.label"
          :data-action="item.action" @click="windowControl(item.action)">
          <component :is="item.icon" />
        </button>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.preview-controls {
  z-index: 49;
  top: 0;
  right: 0;
  height: var(--caption-height);
  -webkit-app-region: no-drag;
}
.preview-controls button {
  display: grid;
  place-items: center;
  width: 46px;
  height: 100%;
}
.preview-controls button:hover { background: var(--muted); }
.preview-controls svg { width: 14px; height: 14px; stroke-width: 1.6; }
.preview-controls[data-style="win32"] button[data-action="close"]:hover { background: #c42b1c; color: white; }
.preview-controls[data-style="linux"] { right: 12px; gap: 10px; }
.preview-controls[data-style="linux"] button {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: color-mix(in srgb, currentColor 9%, transparent);
}
.preview-controls[data-style="linux"] button:hover { background: color-mix(in srgb, currentColor 18%, transparent); }
.preview-controls[data-style="darwin"] { left: 16px; right: auto; height: 40px; gap: 8px; }
.preview-controls[data-style="darwin"] button { width: 12px; height: 12px; border-radius: 50%; color: #262626; }
.preview-controls[data-style="darwin"] [data-action="close"] { order: -1; background: #ff5f57; }
.preview-controls[data-style="darwin"] [data-action="minimize"] { background: #febc2e; }
.preview-controls[data-style="darwin"] [data-action="maximize"] { background: #28c840; }
.preview-controls[data-style="darwin"] svg { width: 9px; height: 9px; opacity: 0; }
.preview-controls[data-style="darwin"]:is(:hover, :focus-within) svg { opacity: 1; }
</style>
