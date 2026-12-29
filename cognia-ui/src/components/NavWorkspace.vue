<script setup lang="ts">
import SidebarTip from '@/components/SidebarTip.vue'
import MemorySettings from '@/components/MemorySettings.vue'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { chatApi, type WorkspacePreview } from '@/api/chat'
import { useChatStore } from '@/stores/chat'
import { toast } from 'vue-sonner'
import {
  IconChevronDown, IconChevronRight, IconDots, IconFolder, IconFolderOpen,
  IconMessagePlus, IconPinFilled, IconPlus, IconSettings, IconX,
} from '@tabler/icons-vue'
import { pickFolders, type SelectedFolder } from '@/api/desktop-agent'
import type { WorkspaceEntry } from '../../electron/policy'
import { useChatTasks } from '@/stores/chat-tasks'
import { useWorkspaces } from '@/stores/workspaces'
import {
  SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuAction,
} from '@/components/ui/sidebar'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ContextMenu, ContextMenuTrigger, ContextMenuContent } from '@/components/ui/context-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import WorkspaceActivity from './WorkspaceActivity.vue'
import WorkspaceMenu from './WorkspaceMenu.vue'
import AgentWorkspace from './AgentWorkspace.vue'
import WorkspaceConversations from './WorkspaceConversations.vue'

const spaces = useWorkspaces()
const tasks = useChatTasks()
const route = useRoute()
const collapsed = ref(false)
const chat = useChatStore()
const folded = ref(new Set<string>())
const previews = ref(new Map<string, WorkspacePreview[]>())
const previewError = ref(false)
let request = 0
async function refreshPreviews() {
  const seq = ++request
  if (!spaces.account || collapsed.value) return
  try {
    const items = await chatApi.workspacePreviews()
    if (seq !== request) return
    const groups = new Map<string, WorkspacePreview[]>()
    for (const item of items) {
      const group = groups.get(item.workspaceId) ?? []
      group.push(item)
      groups.set(item.workspaceId, group)
    }
    chat.indexUnread(items)
    previews.value = groups
    previewError.value = false
  } catch {
    if (seq === request) previewError.value = true
  }
}
watch(() => spaces.account, () => {
  folded.value.clear()
  previews.value.clear()
})
watch([() => spaces.account, () => chat.revision, collapsed], refreshPreviews, { immediate: true })
watch([() => route.params.conversationId, () => spaces.conversationSpace], ([conversation, id]) => {
  if (conversation && id) {
    collapsed.value = false
    folded.value.delete(id)
  }
})
function newConversation(id: string) {
  folded.value.delete(id)
  void spaces.createConversation(id)
}
const dialog = ref<'create' | 'settings' | 'delete'>()
const target = ref<WorkspaceEntry>()
const name = ref('')
const access = ref<WorkspaceEntry['access']>('ask')
const folders = ref<SelectedFolder[]>([])
const picking = ref(false)
const busy = computed(() => spaces.unavailable || picking.value)
const hover = 'size-6 shrink-0 opacity-0 pointer-events-none transition-opacity duration-200 group-hover/label:opacity-100 group-hover/label:pointer-events-auto focus-visible:opacity-100'
function edit(action: 'create' | 'settings' | 'delete', entry?: WorkspaceEntry) {
  target.value = entry
  name.value = entry?.name ?? ''
  access.value = entry?.access ?? 'ask'
  folders.value = entry?.roots.map(path => ({ id: path, path })) ?? []
  dialog.value = action
}
function toggle(id: string) {
  if (folded.value.has(id)) folded.value.delete(id)
  else folded.value.add(id)
}
async function choose() {
  picking.value = true
  try {
    const picked = await pickFolders(spaces.account, folders.value.some(f => f.id !== f.path))
    for (const item of picked)
      if (!folders.value.some(folder => folder.path === item.path)) folders.value.push(item)
  } catch (e) {
    toast.error(e instanceof Error ? e.message : '无法选择目录')
  } finally { picking.value = false }
}
async function submit() {
  if (busy.value) return
  if (target.value && tasks.inWorkspace(target.value.id)) return toast.info('此工作空间仍有任务运行')
  if (dialog.value === 'create') {
    if (!name.value.trim() || !folders.value.length) return
    if (!await spaces.update({ create: name.value.trim(), folders: folders.value.map(folder => folder.id) })) return
    collapsed.value = false
  } else if (target.value && dialog.value === 'settings') {
    if (!await spaces.update({ configure: target.value.id, name: name.value.trim(), access: access.value,
      folders: folders.value.map(f => f.id) })) return
    toast.success('工作空间设置已保存')
  } else if (target.value && dialog.value === 'delete') {
    if (!await spaces.remove(target.value.id)) return
    folded.value.delete(target.value.id)
    toast.success('工作空间已删除，对话已移至默认工作空间')
  }
  dialog.value = undefined
}
</script>

<template>
  <SidebarGroup class="group-data-[collapsible=icon]:hidden shrink-0">
    <SidebarGroupLabel class="group/label flex h-auto min-h-6 w-full gap-1 p-0">
      <span class="shrink-0">工作空间</span>
      <SidebarTip text="折叠或展开工作空间">
        <Button variant="ghost" size="icon" :class="hover" aria-label="折叠或展开工作空间"
          :aria-expanded="!collapsed" @click="collapsed = !collapsed">
          <IconChevronDown class="size-4 transition-transform duration-300" :class="{ 'rotate-180': collapsed }" />
        </Button>
      </SidebarTip>
      <div class="flex-1" />
      <SidebarTip text="工作空间与权限">
        <Button size="icon" variant="ghost" :class="hover" aria-label="工作空间与权限"
          :disabled="busy" @click="spaces.settingsOpen = true"><IconSettings /></Button>
      </SidebarTip>
      <SidebarTip text="新建工作空间">
        <Button size="icon" variant="ghost" :class="hover" aria-label="新建工作空间"
          :disabled="busy" @click="edit('create')"><IconPlus /></Button>
      </SidebarTip>
      <WorkspaceActivity v-if="collapsed" class="mr-2.5" />
    </SidebarGroupLabel>
    <div class="grid transition-[grid-template-rows,opacity] duration-300 ease-in-out"
      :class="collapsed ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'" :inert="collapsed">
      <div class="min-h-0 overflow-hidden">
        <!-- Pin the default row outside the scrolling area so no opaque mask is needed. -->
        <div v-if="spaces.space" class="relative pt-8">
          <SidebarMenu class="max-h-[calc(32vh-2rem)] overflow-y-auto pr-1">
            <li v-for="entry in spaces.visible" :key="entry.id" class="min-w-0">
              <WorkspaceConversations v-slot="{ visibleIds }" :workspace-id="entry.id"
                :expanded="!collapsed && !folded.has(entry.id)" :preview="previews.get(entry.id) ?? []">
                <ContextMenu>
                  <ContextMenuTrigger as-child :disabled="busy || entry.id === 'default'">
                    <div class="group/project group/menu-item flex min-w-0 items-center gap-1 pr-1.5"
                      :class="entry.id === 'default' ? 'absolute inset-x-0 top-0 mr-1' : 'relative'">
                      <SidebarMenuButton :aria-expanded="!folded.has(entry.id)"
                        :tooltip="entry.roots.join(' · ')" class="min-w-0 flex-1 pl-8 pr-1!"
                        @click="toggle(entry.id)">
                        <IconPinFilled v-if="entry.pinned" class="size-3 text-primary" />
                        <span data-i18n-skip class="truncate">{{ entry.name }}</span>
                      </SidebarMenuButton>
                      <button class="absolute left-1 top-1 flex size-6 items-center justify-center rounded hover:bg-sidebar-accent"
                        :aria-label="'折叠或展开 ' + entry.name" :aria-expanded="!folded.has(entry.id)" @click="toggle(entry.id)">
                        <component :is="!folded.has(entry.id) ? IconFolderOpen : IconFolder"
                          class="absolute size-4 transition-opacity group-hover/project:opacity-0 group-focus-within/project:opacity-0" />
                        <IconChevronRight class="size-4 opacity-0 transition-all duration-300 group-hover/project:opacity-100 group-focus-within/project:opacity-100"
                          :class="{ 'rotate-90': !folded.has(entry.id) }" />
                      </button>
                      <div v-if="entry.id !== 'default'"
                        class="flex shrink-0 items-center gap-1 md:hidden group-hover/project:md:flex group-focus-within/project:md:flex has-[[data-state=open]]:md:flex">
                        <SidebarTip text="新建对话">
                          <SidebarMenuAction class="relative! inset-auto!"
                            :disabled="busy" :aria-label="'在 ' + entry.name + ' 新建对话'" @click="newConversation(entry.id)">
                            <IconMessagePlus />
                          </SidebarMenuAction>
                        </SidebarTip>
                        <DropdownMenu>
                          <SidebarTip text="管理工作空间">
                            <DropdownMenuTrigger as-child>
                              <SidebarMenuAction class="relative! inset-auto!" :disabled="busy" :aria-label="'管理 ' + entry.name"><IconDots /></SidebarMenuAction>
                            </DropdownMenuTrigger>
                          </SidebarTip>
                          <DropdownMenuContent side="right" align="start">
                            <WorkspaceMenu :entry="entry" @create="newConversation(entry.id)" @settings="edit('settings', entry)" @remove="edit('delete', entry)" />
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      <WorkspaceActivity :workspace-id="entry.id" :visible-ids="visibleIds" />
                    </div>
                  </ContextMenuTrigger>
                  <ContextMenuContent v-if="entry.id !== 'default'" class="w-48 rounded-lg">
                    <WorkspaceMenu context :entry="entry" @create="newConversation(entry.id)" @settings="edit('settings', entry)" @remove="edit('delete', entry)" />
                  </ContextMenuContent>
                </ContextMenu>
              </WorkspaceConversations>
            </li>
          </SidebarMenu>
          <button v-if="previewError" class="px-2 py-1 text-xs" @click="refreshPreviews">加载失败，重试</button>
        </div>
        <Button v-else-if="spaces.error" size="sm" variant="ghost" @click="spaces.update('get')">重新加载工作空间</Button>
      </div>
    </div>
  </SidebarGroup>
  <Dialog :open="!!dialog" @update:open="open => { if (!open) dialog = undefined }">
    <DialogContent class="max-h-[90vh] overflow-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{{ dialog === 'delete' ? '删除工作空间' : dialog === 'settings' ? '工作空间设置' : '新建工作空间' }}</DialogTitle>
        <DialogDescription v-if="dialog === 'delete'">删除「{{ target?.name }}」后，所有对话（含归档）将移回默认工作空间。此工作空间专属的记忆将一并删除。磁盘上的文件夹和文件会保留。</DialogDescription>
        <DialogDescription v-else-if="dialog === 'settings'">修改项目名称、文件夹和本机权限。移除文件夹只会取消授权，不会删除磁盘文件。</DialogDescription>
        <DialogDescription v-else>可以选择多个文件夹。创建后，点击工作空间旁的新建对话按钮开始研究。</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" @submit.prevent="submit">
        <div v-if="dialog !== 'delete'" class="grid gap-2">
          <Label for="workspace-name">项目名称</Label>
          <Input id="workspace-name" v-model="name" autofocus maxlength="60" placeholder="例如 毕业论文" />
        </div>
        <div v-if="dialog !== 'delete'" class="grid gap-2">
          <div class="flex items-center justify-between">
            <Label>授权文件夹</Label>
            <Button type="button" size="sm" variant="outline" :disabled="busy" @click="choose">
              <IconFolderOpen />{{ folders.length ? '继续添加' : '选择文件夹' }}
            </Button>
          </div>
          <div class="max-h-48 divide-y overflow-y-auto rounded-lg border">
            <p v-if="!folders.length" class="p-3 text-xs text-muted-foreground">请至少选择一个文件夹，可多选</p>
            <div v-for="(folder, index) in folders" :key="folder.id" class="flex items-center gap-2 p-2">
              <span class="text-xs text-muted-foreground">@{{ index + 1 }}</span>
              <span data-i18n-skip class="min-w-0 flex-1 break-all font-mono text-xs">{{ folder.path }}</span>
              <Button type="button" variant="ghost" size="icon-xs" :aria-label="'移除 ' + folder.path"
                @click="folders.splice(index, 1)"><IconX /></Button>
            </div>
          </div>
        </div>
        <div v-if="dialog === 'settings'" class="grid gap-2">
          <MemorySettings v-if="target" :workspace="target.id" />
          <Label for="project-access">本机权限</Label>
          <Select v-model="access">
            <SelectTrigger id="project-access" class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ask">允许读取、写入与命令</SelectItem>
              <SelectItem value="read">只读 · 禁止写入和命令</SelectItem>
              <SelectItem value="off">禁止文件和命令操作</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="busy" @click="dialog = undefined">取消</Button>
          <Button type="submit" :variant="dialog === 'delete' ? 'destructive' : 'default'"
            :disabled="busy || (dialog !== 'delete' && (!name.trim() || !folders.length))">
            {{ dialog === 'delete' ? '确认删除' : dialog === 'settings' ? '保存' : '创建工作空间' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
  <AgentWorkspace />
</template>
