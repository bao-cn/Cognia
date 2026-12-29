<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { IconBolt, IconSearch } from '@tabler/icons-vue'
import { toast } from 'vue-sonner'
import { adminSkillApi } from '@/api/skills'
import { useUserStore } from '@/stores/user'
import type { AdminSkill, PageResult } from '@/types/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const user = useUserStore()
const canUpdate = computed(() => user.hasPermission('skill:update'))
const data = ref<PageResult<AdminSkill>>()
const keyword = ref('')
const visibility = ref('all')
const status = ref('all')
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const target = ref<AdminSkill>()
const preview = ref<AdminSkill>()
let seq = 0
async function load(page = 1): Promise<void> {
  const current = ++seq
  loading.value = true
  error.value = ''
  try {
    const result = await adminSkillApi.list({
      page, size: 20, keyword: keyword.value.trim(),
      isPublic: visibility.value === 'all' ? undefined : visibility.value === 'public',
      enabled: status.value === 'all' ? undefined : status.value === 'enabled',
    })
    if (seq !== current) return
    if (!result.records.length && page > 1) return load(page - 1)
    data.value = result
  } catch (e) {
    if (seq === current) error.value = e instanceof Error ? e.message : '无法加载技能'
  } finally {
    if (seq === current) loading.value = false
  }
}
async function toggle() {
  if (!target.value || saving.value || !canUpdate.value) return
  saving.value = true
  try {
    await adminSkillApi.setEnabled(target.value.id, !target.value.enabled)
    target.value = undefined
    toast.success('技能状态已更新')
    await load(data.value?.page)
  } catch (e) {
    toast.error(e instanceof Error ? e.message : '更新失败')
  } finally { saving.value = false }
}
onMounted(() => load())
</script>

<template>
  <div class="flex flex-col gap-4 p-4 md:p-6">
    <header>
      <h1 class="flex items-center gap-2 text-xl font-semibold"><IconBolt class="size-5" />技能管理</h1>
      <p class="mt-1 text-sm text-muted-foreground">管理个人和团队空间的技能。仅公开技能可在此查看指令。{{ canUpdate ? '' : '当前账号仅可查看。' }}</p>
    </header>
    <section class="rounded-xl border bg-card">
      <form class="flex flex-wrap items-center gap-2 border-b px-4 py-3" @submit.prevent="load()">
        <Input v-model="keyword" class="max-w-sm" placeholder="搜索技能名称或空间标识" maxlength="100" aria-label="搜索技能" />
        <Select v-model="visibility" @update:model-value="() => load()">
          <SelectTrigger aria-label="可见性"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">全部可见性</SelectItem><SelectItem value="public">公开</SelectItem><SelectItem value="private">私有</SelectItem></SelectContent>
        </Select>
        <Select v-model="status" @update:model-value="() => load()">
          <SelectTrigger aria-label="启用状态"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">全部状态</SelectItem><SelectItem value="enabled">已启用</SelectItem><SelectItem value="disabled">已停用</SelectItem></SelectContent>
        </Select>
        <Button type="submit" variant="outline" :disabled="loading"><IconSearch />搜索</Button>
      </form>
      <div v-if="loading" class="flex justify-center p-10"><Spinner /></div>
      <div v-else-if="error" class="p-8 text-center text-sm text-destructive">{{ error }} <Button variant="link" @click="load()">重试</Button></div>
      <div v-else-if="!data?.records.length" class="p-12 text-center text-sm text-muted-foreground">没有匹配的技能</div>
      <template v-else>
        <Table>
          <TableHeader><TableRow>
            <TableHead class="pl-4">技能名称</TableHead><TableHead>所属空间</TableHead><TableHead>可见性</TableHead>
            <TableHead>订阅数</TableHead><TableHead>状态</TableHead><TableHead class="pr-4 text-right">操作</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            <TableRow v-for="row in data.records" :key="row.id">
              <TableCell data-i18n-skip class="max-w-64 truncate pl-4 font-medium">{{ row.name }}</TableCell>
              <TableCell>{{ row.ownerType === 'TEAM' ? '团队' : '个人' }} · @{{ row.ownerSlug }}</TableCell>
              <TableCell>{{ row.isPublic ? '公开' : '私有' }}</TableCell>
              <TableCell>{{ row.subscribers }}</TableCell>
              <TableCell><Badge :variant="row.enabled ? 'secondary' : 'destructive'">{{ row.enabled ? '已启用' : '已停用' }}</Badge></TableCell>
              <TableCell class="pr-4 text-right">
                <Button v-if="row.isPublic" size="sm" variant="ghost" @click="preview = row">查看指令</Button>
                <Button v-if="canUpdate" size="sm" variant="outline" :class="{ 'text-destructive': row.enabled }" @click="target = row">{{ row.enabled ? '停用' : '恢复' }}</Button>
                <span v-if="!row.isPublic && !canUpdate">—</span>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <footer class="flex items-center justify-end gap-3 border-t px-4 py-3 text-xs text-muted-foreground">
          共 {{ data.total }} 项 · 第 {{ data.page }} / {{ data.pages }} 页
          <Button variant="outline" size="sm" :disabled="data.page <= 1" @click="load(data.page - 1)">上一页</Button>
          <Button variant="outline" size="sm" :disabled="data.page >= data.pages" @click="load(data.page + 1)">下一页</Button>
        </footer>
      </template>
    </section>
    <Dialog :open="!!target" @update:open="target = undefined">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{{ target?.enabled ? '停用' : '恢复' }}「{{ target?.name }}」？</DialogTitle>
          <DialogDescription>{{ target?.enabled ? '所有成员和订阅者将暂时无法使用。现有订阅会保留。' : '按原有的空间权限和订阅状态恢复使用。' }}</DialogDescription>
        </DialogHeader>
        <DialogFooter><Button variant="outline" @click="target = undefined">取消</Button><Button :disabled="saving" @click="toggle">确认</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog :open="!!preview" @update:open="preview = undefined">
      <DialogContent>
        <DialogHeader><DialogTitle>{{ preview?.name }}</DialogTitle><DialogDescription>公开指令 · @{{ preview?.ownerSlug }}</DialogDescription></DialogHeader>
        <pre data-i18n-skip class="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words text-sm">{{ preview?.publicInstructions }}</pre>
      </DialogContent>
    </Dialog>
  </div>
</template>
