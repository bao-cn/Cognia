<script setup lang="ts">
import { ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { teamApi, type TeamRequest } from '@/api/team'
import type { TeamDetail } from '@/types/api'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { IconUserPlus, IconRefresh } from '@tabler/icons-vue'

const props = defineProps<{ team: TeamDetail }>()
const emit = defineEmits<{ joined: [] }>()
const pending = ref<TeamRequest[]>([])
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const open = ref(false)
const reason = ref('')
let revision = 0
async function load() {
  const seq = ++revision
  loading.value = true
  error.value = ''
  try {
    const rows = await teamApi.requests(props.team.id)
    if (revision === seq) pending.value = rows
  } catch (e) {
    if (revision === seq) error.value = e instanceof Error ? e.message : '无法加载加入申请'
  } finally { if (revision === seq) loading.value = false }
}
watch(() => props.team.id, () => {
  pending.value = []
  reason.value = ''
  open.value = false
  void load()
}, { immediate: true })

async function change(item?: TeamRequest, approve?: boolean) {
  if (saving.value) return
  const id = props.team.id
  saving.value = true
  try {
    if (!item) await teamApi.apply(id, reason.value.trim())
    else if (approve === undefined) await teamApi.withdraw(id, item.id)
    else await teamApi.review(id, item.id, approve)
    if (id !== props.team.id) return
    toast.success(!item ? '加入申请已提交' : approve === undefined ? '已撤回申请' : approve ? '已通过申请' : '已拒绝申请')
    open.value = false
    reason.value = ''
    if (approve) emit('joined')
  } catch (e) { toast.error(e instanceof Error ? e.message : '操作失败') }
  finally { saving.value = false; if (id === props.team.id) await load() }
}
</script>

<template>
  <section v-if="team.isOwner" class="divide-y rounded-xl border bg-card">
    <header class="flex items-center justify-between gap-3 p-4">
      <div>
        <h2 class="text-sm font-semibold">加入申请 · {{ pending.length }}</h2>
        <p class="mt-1 text-xs text-muted-foreground">{{ team.joinRequestsEnabled ? '审核通过后将使用当前默认权限。' : '已关闭新申请，仍可处理已提交的申请。' }}</p>
      </div>
      <Button size="icon-sm" variant="ghost" aria-label="刷新加入申请" :disabled="loading || saving" @click="load"><IconRefresh :class="loading && 'animate-spin'" /></Button>
    </header>
    <p v-if="error" class="p-4 text-sm text-destructive">{{ error }}</p>
    <p v-else-if="!pending.length" class="p-4 text-sm text-muted-foreground">{{ loading ? '正在读取申请…' : '暂无待审核申请' }}</p>
    <article v-for="item in pending" :key="item.id" class="flex flex-wrap items-center gap-2 p-4">
      <div class="min-w-0 flex-1 basis-48">
        <RouterLink :to="'/' + item.username" class="text-sm font-medium hover:underline" data-i18n-skip>{{ item.nickname || item.username }} · @{{ item.username }}</RouterLink>
        <p class="mt-1 text-xs text-muted-foreground">{{ item.createdAt }}</p>
        <p v-if="item.reason" class="mt-2 text-sm break-all whitespace-pre-wrap" data-i18n-skip>{{ item.reason }}</p>
      </div>
      <Button size="sm" variant="outline" :disabled="saving || loading" @click="change(item, false)">拒绝</Button>
      <Button size="sm" :disabled="saving || loading" @click="change(item, true)">通过</Button>
    </article>
  </section>
  <Spinner v-else-if="loading" />
  <Button v-else-if="error" variant="outline" @click="load">重新加载申请状态</Button>
  <div v-else-if="pending.length" class="flex items-center gap-2 text-sm text-muted-foreground">
    等待审核<Button variant="outline" size="sm" :disabled="saving" @click="change(pending[0])">撤回申请</Button>
  </div>
  <Button v-else-if="team.joinRequestsEnabled" class="rounded-full" @click="open = true"><IconUserPlus />申请加入</Button>
  <Dialog v-model:open="open">
    <DialogContent>
      <DialogHeader><DialogTitle>申请加入「{{ team.name }}」</DialogTitle><DialogDescription>团队所有者审核后，你将收到站内通知。</DialogDescription></DialogHeader>
      <Label for="join-reason">申请理由（可选）</Label>
      <Textarea id="join-reason" v-model="reason" maxlength="300" placeholder="介绍一下你希望参与的工作" />
      <DialogFooter>
        <Button variant="outline" :disabled="saving" @click="open = false">取消</Button>
        <Button :disabled="saving" @click="change()"><Spinner v-if="saving" />提交申请</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
