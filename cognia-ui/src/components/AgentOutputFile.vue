<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useElementVisibility } from '@vueuse/core'
import { ChevronDownIcon, DownloadIcon, ExternalLinkIcon, FileIcon, FolderOpenIcon, LoaderCircleIcon } from '@lucide/vue'
import { toast } from 'vue-sonner'
import { fileAction, fileApps, fileIcon, saveDownload, type Download, type FileApp } from '@/api/desktop-agent'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

const props = defineProps<{ file: Download, account: string }>()
const apps = ref<FileApp[]>([])
const ext = computed(() => props.file.name.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toLowerCase() ?? '')
const info = computed(() => {
  if (/^(docx?|odt|rtf)$/.test(ext.value)) return { label: 'Word 文档', text: 'W', color: 'bg-blue-600' }
  if (/^(xlsx?|ods|csv|tsv)$/.test(ext.value)) return { label: '电子表格', text: 'X', color: 'bg-emerald-600' }
  if (/^(pptx?|odp)$/.test(ext.value)) return { label: '演示文稿', text: 'P', color: 'bg-orange-600' }
  if (ext.value === 'pdf') return { label: 'PDF 文档', text: 'PDF', color: 'bg-red-600' }
  return { label: ext.value.toUpperCase() || '文件', text: '', color: 'bg-muted-foreground' }
})
const size = computed(() => {
  const bytes = props.file.size ?? 0
  return bytes < 1024 ? bytes + ' B' : bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB'
})
const primary = computed(() => props.file.canOpen ? 'open' : 'reveal')
const card = ref<HTMLElement>()
const visible = useElementVisibility(card)
const documentIcon = ref<string>()
watch([visible, () => props.file.id, () => props.account, () => props.file.missing], async ([shown, id, account, missing], previous, onCleanup) => {
  if (id !== previous[1] || account !== previous[2] || missing) documentIcon.value = undefined
  if (!shown || missing || documentIcon.value) return
  let stale = false
  onCleanup(() => { stale = true })
  try {
    const icon = await fileIcon(id, account)
    if (!stale) documentIcon.value = icon
  } catch { /* Keep the file type fallback when the system has no associated icon. */ }
}, { immediate: true })
const preferred = computed(() => apps.value.find(item => item.preferred))
const openTitle = computed(() => '使用' + (preferred.value ? ' ' + preferred.value.name + ' ' : '默认应用') + '打开')
const busy = ref(false)
let request = 0
async function loadApps(refresh = false) {
  const current = ++request
  if (!props.file.canOpen || props.file.missing) return
  const items = await fileApps(props.file.id, props.account, refresh).catch(() => [])
  if (current === request) apps.value = items
}
watch([() => props.file.id, () => props.account, () => props.file.canOpen, () => props.file.missing], () => {
  ++request
  apps.value = []
  if (visible.value) void loadApps()
})
watch(visible, shown => { if (shown) void loadApps() }, { immediate: true })
async function run(action: 'open' | 'choose' | 'reveal' | 'save', app?: string) {
  if (busy.value) return
  busy.value = true
  try {
    if (action === 'save') {
      if (await saveDownload(props.file.id, props.account)) toast.success('文件已保存')
    } else await fileAction(props.file.id, props.account, action, app)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    toast.error(message.replace(/^.*?Error invoking remote method .*?Error: /, '') || '文件操作失败')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div ref="card" data-output-file class="flex min-w-0 items-center gap-2 rounded-xl border bg-muted/30 px-2.5 py-2">
    <button type="button" class="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md text-left"
      :title="file.name" :aria-label="(file.canOpen ? '打开 ' : '定位 ') + file.name" @click="run(primary)">
      <span class="grid size-10 shrink-0 place-items-center rounded-lg border bg-background">
        <img v-if="documentIcon" data-document-icon :src="documentIcon" alt="" class="size-7 object-contain" @error="documentIcon = undefined" />
        <span v-else class="grid h-6 w-5 place-items-center rounded-sm font-bold text-white" :class="[info.color, info.text === 'PDF' ? 'text-[9px]' : 'text-xs']">
          <template v-if="info.text">{{ info.text }}</template><FileIcon v-else class="size-3.5" />
        </span>
      </span>
      <span class="min-w-0">
        <span class="block truncate text-sm font-medium" data-i18n-skip>{{ file.name }}</span>
        <span class="block truncate text-xs text-muted-foreground"><template v-if="file.missing">文件不存在，可能已被移动或删除</template><template v-else>{{ info.label }} · {{ size }}</template>{{ file.temporary ? ' · 退出前请保存' : '' }}</span>
      </span>
    </button>
    <div class="flex shrink-0 items-center divide-x rounded-md border bg-background">
      <Button v-if="file.canOpen" type="button" size="icon-xs" variant="ghost" class="w-7 rounded-r-none"
        data-default-app :aria-label="openTitle + ' ' + file.name" :title="openTitle" :disabled="busy" @click="run('open')">
        <LoaderCircleIcon v-if="busy" class="animate-spin" />
        <img v-else-if="preferred?.icon" :src="preferred.icon" alt="" class="size-4 object-contain" />
        <span v-else class="text-xs" data-i18n-skip>{{ preferred?.name.slice(0, 1) || '打开' }}</span>
      </Button>
      <Button v-else type="button" size="icon-xs" variant="ghost" class="rounded-r-none"
        :aria-label="'下载 ' + file.name" title="另存为" @click="run('save')">
        <DownloadIcon />
      </Button>
      <DropdownMenu @update:open="open => open && loadApps(true)">
        <DropdownMenuTrigger as-child>
          <Button type="button" variant="ghost" size="icon-xs" class="w-5 rounded-l-none" :aria-label="'打开方式 ' + file.name" title="打开方式">
            <ChevronDownIcon class="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="min-w-48 max-w-72 rounded-xl" data-file-actions>
          <template v-if="file.canOpen">
            <DropdownMenuItem v-if="!preferred" @select="run('open')">
              <ExternalLinkIcon />使用默认应用打开
            </DropdownMenuItem>
            <DropdownMenuItem v-for="app in apps" :key="app.id" @select="app.preferred ? run('open') : run('choose', app.id)">
              <img v-if="app.icon" :src="app.icon" alt="" class="size-4 shrink-0 object-contain" />
              <span v-else class="size-4 shrink-0 text-center text-xs" data-i18n-skip>{{ app.name.slice(0, 1) }}</span>
              <span class="truncate" data-i18n-skip>{{ app.name }}{{ app.preferred ? '（默认）' : '' }}</span>
            </DropdownMenuItem>
            <DropdownMenuItem @select="run('choose')"><ExternalLinkIcon />选择其他应用…</DropdownMenuItem>
            <DropdownMenuSeparator />
          </template>
          <DropdownMenuItem @select="run('reveal')"><FolderOpenIcon />显示文件位置</DropdownMenuItem>
          <DropdownMenuItem :aria-label="'下载 ' + file.name" @select="run('save')"><DownloadIcon />另存为…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </div>
</template>
