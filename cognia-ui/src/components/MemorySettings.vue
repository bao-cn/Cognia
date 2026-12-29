<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { IconBrain, IconChevronRight, IconPencil, IconPlus, IconTrash } from '@tabler/icons-vue'
import { toast } from 'vue-sonner'
import { memoryApi, type ManualMemory, type MemorySettings } from '@/api/memory'
import { useWorkspaces } from '@/stores/workspaces'
import { useUserStore } from '@/stores/user'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Spinner } from '@/components/ui/spinner'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const props = defineProps<{ workspace?: string }>()
const spaces = useWorkspaces()
const user = useUserStore()
const state = ref<MemorySettings>()
const busy = ref(false)
const error = ref('')
const open = ref(false)
const view = ref<'list' | 'edit' | 'remove'>('list')
const selected = ref<ManualMemory>()
const text = ref('')
const scope = ref('personal')
const filter = ref('all')
const options = computed(() => {
  const choices = new Map([['personal', '个人偏好 · 所有工作空间'], ['default', '默认工作空间']])
  for (const entry of spaces.space?.entries ?? []) choices.set(entry.id, entry.name)
  for (const item of state.value?.items ?? []) {
    const id = item.workspaceId
    if (id && !choices.has(id)) choices.set(id, '其他工作空间 · ' + id.slice(0, 8))
  }
  return choices
})
const items = computed(() => (state.value?.items ?? []).filter(item =>
  filter.value === 'all' || (item.workspaceId ?? 'personal') === filter.value))

async function refresh(action?: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (action) {
      await action()
      view.value = 'list'
      toast.success('记忆设置已更新')
    }
    state.value = await memoryApi.list()
  } catch (e) {
    error.value = e instanceof Error ? e.message : '无法更新记忆，请重试'
  } finally { busy.value = false }
}
onMounted(() => { if (!props.workspace) void refresh() })
function manage() {
  filter.value = props.workspace ?? 'all'
  view.value = 'list'
  open.value = true
  void refresh()
}
function edit(item?: ManualMemory) {
  selected.value = item
  scope.value = item ? item.workspaceId ?? 'personal' : filter.value === 'all' ? 'personal' : filter.value
  text.value = item?.content ?? ''
  view.value = 'edit'
  error.value = ''
}
function submit() {
  const item = selected.value
  if (view.value === 'remove' && item) void refresh(() => memoryApi.remove(item))
  else if (view.value === 'edit' && text.value.trim())
    void refresh(() => memoryApi.save(text.value.trim(), scope.value === 'personal' ? null : scope.value, item))
}
</script>

<template>
  <Button v-if="workspace && user.hasPermission('chat:use')" type="button" variant="outline" @click="manage"><IconBrain />工作空间记忆</Button>
  <section v-else-if="!workspace" class="flex w-full max-w-lg flex-col gap-2">
    <h3 class="text-lg font-bold">记忆</h3>
    <div class="divide-y rounded-2xl bg-muted">
      <div class="flex items-center justify-between gap-4 p-3">
        <div>
          <Label for="memory-enabled">使用记忆</Label>
          <p class="mt-1 text-xs leading-5 text-muted-foreground">自动记住偏好、项目约定和任务进度。相关记忆会随问题发送给所选模型。临时对话不读写记忆。</p>
          <p v-if="state && !state.enabled" class="text-xs leading-5 text-muted-foreground">关闭后保留已有内容，暂停引用和自动写入。</p>
        </div>
        <Spinner v-if="busy" />
        <Switch v-else-if="state" id="memory-enabled" :model-value="state.enabled" aria-label="使用记忆"
          @update:model-value="v => refresh(() => memoryApi.toggle(v))" />
      </div>
      <Button type="button" variant="ghost" class="h-12 w-full justify-start gap-2 rounded-b-2xl px-3" :disabled="busy" @click="manage">
        <IconBrain class="text-violet-500" />管理我添加的记忆
        <span class="ml-auto text-muted-foreground">{{ state?.items.length }}</span><IconChevronRight class="text-muted-foreground" />
      </Button>
    </div>
    <p v-if="error && !open" class="text-xs text-destructive">{{ error }} <Button size="sm" variant="link" @click="refresh()">重试</Button></p>
  </section>

  <Dialog :open="open" @update:open="v => { if (!busy) open = v }">
    <DialogContent class="max-h-[85dvh] gap-4 overflow-y-auto sm:max-w-lg" :show-close-button="!busy">
      <DialogHeader>
        <DialogTitle>{{ view === 'list' ? '我添加的记忆' : view === 'remove' ? '删除这条记忆？' : selected ? '编辑记忆' : '添加记忆' }}</DialogTitle>
        <DialogDescription v-if="view === 'remove'">删除后将不再引用此条内容，已有对话不会改变。</DialogDescription>
        <DialogDescription v-else>只有你可以编辑手动记忆。自动记忆由系统维护，不在此处显示。</DialogDescription>
      </DialogHeader>
      <p v-if="state && !state.enabled" class="text-xs text-muted-foreground">记忆已关闭。可先保存内容，在设置中开启后生效。</p>
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <template v-if="view === 'list'">
        <div class="flex min-w-0 items-center gap-2">
          <Select v-model="filter">
            <SelectTrigger class="min-w-0 flex-1" aria-label="筛选记忆范围"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部范围</SelectItem>
              <SelectItem v-for="[id, name] of options" :key="id" :value="id">{{ name }}</SelectItem>
            </SelectContent>
          </Select>
          <Button type="button" :disabled="busy || !state" @click="edit()"><IconPlus />添加记忆</Button>
        </div>
        <Spinner v-if="busy" class="mx-auto my-6" />
        <Button v-else-if="error" variant="outline" @click="refresh()">重新加载</Button>
        <div v-else-if="items.length" class="max-h-[46dvh] divide-y overflow-y-auto">
          <article v-for="item in items" :key="item.id" class="flex items-start gap-1 py-3">
            <div class="min-w-0 flex-1">
              <Badge variant="secondary" class="max-w-full truncate">{{ options.get(item.workspaceId ?? 'personal') }}</Badge>
              <p class="mt-2 text-sm break-words whitespace-pre-wrap" data-i18n-skip>{{ item.content }}</p>
            </div>
            <Button variant="ghost" size="icon-sm" aria-label="编辑记忆" @click="edit(item)"><IconPencil /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="删除记忆" @click="selected = item; view = 'remove'"><IconTrash /></Button>
          </article>
        </div>
        <div v-else class="grid justify-items-center gap-2 rounded-xl border border-dashed px-5 py-9 text-center text-sm text-muted-foreground">
          <IconBrain class="size-6" /><p>还没有添加记忆</p><p class="text-xs">可以记下回复风格、常用文档格式或项目约定。</p>
        </div>
      </template>
      <form v-else class="grid gap-3" @submit.prevent.stop="submit">
        <p v-if="view === 'remove'" data-i18n-skip class="max-h-48 overflow-auto rounded-lg bg-muted p-3 text-sm break-words whitespace-pre-wrap">{{ selected?.content }}</p>
        <template v-else>
          <Label for="memory-scope">适用范围</Label>
          <Select v-model="scope" :disabled="busy">
            <SelectTrigger id="memory-scope" class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="[id, name] of options" :key="id" :value="id">{{ name }}</SelectItem>
            </SelectContent>
          </Select>
          <Label for="memory-text">希望 Cognia 记住什么？</Label>
          <Textarea id="memory-text" v-model="text" autofocus required maxlength="600" class="min-h-32" :disabled="busy"
            :placeholder="scope === 'personal' ? '例如，回答时先给结论，再解释原因。' : '例如，项目文档统一使用宋体和三线表。'" />
          <div class="flex justify-between text-xs text-muted-foreground"><span>请勿保存密码或密钥。</span>{{ text.length }}/600</div>
        </template>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="busy" @click="view = 'list'; error = ''">取消</Button>
          <Button type="submit" :disabled="busy || view === 'edit' && !text.trim()" :variant="view === 'remove' ? 'destructive' : 'default'">
            <Spinner v-if="busy" />{{ view === 'remove' ? '确认删除' : '保存记忆' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
