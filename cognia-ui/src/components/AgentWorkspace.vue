<script setup lang="ts">
import MemorySettings from '@/components/MemorySettings.vue'
import { storeToRefs } from 'pinia'
import { FolderOpenIcon } from '@lucide/vue'
import { useChatTasks } from '@/stores/chat-tasks'
import { useWorkspaces } from '@/stores/workspaces'
import type { WorkspaceAction } from '../../electron/workspace'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Label } from '@/components/ui/label'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select'

const store = useWorkspaces()
const tasks = useChatTasks()
const { settingsOpen: open, space, loading, error } = storeToRefs(store)
const { update } = store
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>工作空间与权限</DialogTitle>
        <DialogDescription v-if="space?.isDefault">默认工作空间可切换检索与研究。每个对话有独立的本机目录，后续消息可继续使用之前的文件。临时对话文件在退出客户端时清理。</DialogDescription>
        <DialogDescription v-else>每个工作空间独立保存本机权限。编号对应工具可使用的目录。可在聊天框调整审批等级。</DialogDescription>
      </DialogHeader>
      <p v-if="error" class="text-sm text-destructive">{{ error }}</p>
      <Spinner v-if="loading && !space" />
      <template v-if="space">
        <section class="grid gap-2 rounded-lg border p-3">
          <h3 class="flex items-center gap-2 text-sm font-medium"><FolderOpenIcon class="size-4" />{{ space.name }}</h3>
          <div v-for="(root, index) in space.roots" :key="root" class="flex items-center gap-2">
            <span class="text-xs font-medium">@{{ index + 1 }}</span>
            <p data-i18n-skip class="min-w-0 flex-1 break-all font-mono text-xs text-muted-foreground">{{ root }}</p>
            <Button size="sm" variant="outline" :disabled="loading" @click="update({ open: index })">打开目录</Button>
          </div>
        </section>
        <div class="grid gap-2">
          <MemorySettings :workspace="space.id" />
          <Label for="workspace-access">本机权限</Label>
          <Select :model-value="space.access" :disabled="loading || tasks.inWorkspace(space.id)" @update:model-value="value => update(value as WorkspaceAction)">
            <SelectTrigger id="workspace-access" class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ask">允许读取、写入与命令</SelectItem>
              <SelectItem value="read">只读 · 禁止写入和命令</SelectItem>
              <SelectItem value="off">禁止文件和命令操作</SelectItem>
            </SelectContent>
          </Select>
          <p v-if="tasks.inWorkspace(space.id)" class="text-xs text-muted-foreground">此工作空间的任务结束后可修改本机权限。各对话的审批等级仍可单独调整。</p>
          <p class="text-xs leading-relaxed text-muted-foreground">审批等级不能放宽此处的限制。工具结果会发送给模型。命令可能访问工作空间之外的文件。管理员命令需要单次确认和系统授权。</p>
        </div>
      </template>
    </DialogContent>
  </Dialog>
</template>
