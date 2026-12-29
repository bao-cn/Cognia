<script setup lang="ts">
import { computed, ref } from 'vue'
import { CheckIcon, ChevronDownIcon, ShieldCheckIcon } from '@lucide/vue'
import { modes, useAgentPermissions } from '@/stores/agent-permissions'
import { restrictMode, type ApprovalMode } from '../../electron/policy'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'

const props = defineProps<{ defaults?: boolean, disabled?: boolean, running?: boolean }>()
const mode = defineModel<ApprovalMode>()
const policy = useAgentPermissions()
const confirming = ref(false)
const selected = computed(() => {
  const value = props.defaults ? policy.defaultMode : restrictMode(mode.value ?? policy.defaultMode, policy.ceiling)
  return modes.find(item => item.value === value)!
})
function choose(value: ApprovalMode) {
  confirming.value = false
  if (props.disabled || restrictMode(value, policy.ceiling) !== value) return
  if (props.defaults) policy.save(value)
  else mode.value = value
}
</script>

<template>
  <DropdownMenu @update:open="open => open && policy.refresh()">
    <DropdownMenuTrigger as-child>
      <Button type="button" size="sm" variant="ghost" class="gap-1.5 rounded-full px-2.5"
        :class="{ 'text-orange-600 dark:text-orange-400': selected.value === 'full' }" :disabled="disabled"
        :aria-label="defaults ? '默认 Agent 权限' : '当前 Agent 权限'">
        <ShieldCheckIcon v-if="!defaults" />{{ selected.label }}<ChevronDownIcon class="size-3.5" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent class="w-80 rounded-xl" :side="defaults ? 'bottom' : 'top'" :align="defaults ? 'end' : 'start'">
      <DropdownMenuItem v-for="item in modes" :key="item.value" class="gap-3 rounded-lg px-3 py-2"
        :disabled="restrictMode(item.value, policy.ceiling) !== item.value"
        @select="item.value === 'full' && selected.value !== 'full' ? confirming = true : choose(item.value)">
        <div class="flex flex-1 flex-col gap-0.5" :class="{ 'text-orange-600 dark:text-orange-400': item.value === 'full' }">
          <span class="font-medium">{{ item.label }}</span>
          <span class="text-xs" :class="{ 'text-muted-foreground': item.value !== 'full' }">
            {{ restrictMode(item.value, policy.ceiling) !== item.value ? '管理员已禁用' : item.hint }}
          </span>
        </div>
        <CheckIcon v-if="selected.value === item.value" />
      </DropdownMenuItem>
      <p v-if="running" class="border-t px-3 py-2 text-xs text-muted-foreground">
        从下次工具调用起生效，已弹出的审批仍需确认。
      </p>
    </DropdownMenuContent>
  </DropdownMenu>
  <Dialog v-model:open="confirming">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>开启完全访问权限？</DialogTitle>
        <DialogDescription>
          {{ defaults ? '此设备上的新对话将默认使用该权限。' : '仅对当前对话生效。' }}
          Agent 可直接访问工作空间外的文件、联网，并在允许命令的工作空间以你的身份运行程序。管理员命令仍须单独确认并通过系统授权。管理员和本机禁用的操作仍不可用。
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" @click="confirming = false">取消</Button>
        <Button variant="destructive" @click="choose('full')">开启完全访问权限</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
