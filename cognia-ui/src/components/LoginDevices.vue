<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { IconDeviceDesktop, IconDeviceMobile, IconRefresh } from '@tabler/icons-vue'
import { toast } from 'vue-sonner'
import { authApi, type LoginDevice } from '@/api/auth'
import { useUserStore } from '@/stores/user'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Spinner } from '@/components/ui/spinner'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'

const open = defineModel<boolean>('open')
const devices = ref<LoginDevice[]>([])
const target = ref<LoginDevice | 'others'>()
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const router = useRouter()
const user = useUserStore()
const date = (time?: number) => time ? new Date(Number(time)).toLocaleString() : '未知'
let sequence = 0
async function load() {
  const request = ++sequence
  loading.value = true
  error.value = ''
  try {
    const rows = await authApi.devices()
    if (request === sequence) devices.value = rows
  } catch (e) {
    if (request === sequence) error.value = e instanceof Error ? e.message : '加载失败'
  } finally {
    if (request === sequence) loading.value = false
  }
}
watch(open, show => {
  target.value = undefined
  devices.value = []
  if (show) void load()
  else sequence++
})
async function confirm() {
  const selected = target.value
  if (!selected || saving.value) return
  saving.value = true
  try {
    if (selected !== 'others' && selected.current) {
      await user.logout()
      open.value = false
      await router.replace('/sign')
      return
    }
    await authApi.revokeDevice(selected === 'others' ? 'others' : selected.id)
    toast.success(selected === 'others' ? '其他设备已退出登录' : '设备已退出登录')
  } catch (e) {
    toast.error(e instanceof Error ? e.message : '操作失败')
  } finally {
    saving.value = false
    target.value = undefined
    if (open.value) void load()
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[88dvh] min-w-0 overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2">
          登录设备管理
          <Button variant="ghost" size="icon-sm" aria-label="刷新设备列表" :disabled="loading || saving" @click="load">
            <IconRefresh :class="{ 'animate-spin': loading }" />
          </Button>
        </DialogTitle>
        <DialogDescription>按最后活跃时间排序，当前设备置顶。IP 为最近一次访问的地址。</DialogDescription>
      </DialogHeader>
      <div v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</div>
      <Spinner v-else-if="loading && !devices.length" class="mx-auto my-8" />
      <div v-else class="min-w-0 divide-y rounded-xl border">
        <article v-for="item in devices" :key="item.id" class="flex items-start gap-3 p-4">
          <component :is="item.mobile ? IconDeviceMobile : IconDeviceDesktop" class="mt-1 size-5 shrink-0 text-muted-foreground" />
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2 text-sm font-medium">
              {{ item.name }}
              <Badge v-if="item.current" variant="secondary">当前设备</Badge>
              <Button variant="ghost" size="sm" class="ml-auto h-7 text-destructive" :disabled="loading || saving" @click="target = item">退出登录</Button>
            </div>
            <dl class="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground">
              <dt>IP 地址</dt><dd class="break-all">{{ item.ip || '未知' }}</dd>
              <dt>登录时间</dt><dd>{{ date(item.loginTime) }}</dd>
              <dt>最后活跃</dt><dd>{{ date(item.lastActiveTime) }}</dd>
            </dl>
          </div>
        </article>
      </div>
      <DialogFooter>
        <Button variant="outline" class="text-destructive" :disabled="loading || saving || !devices.some(d => !d.current)" @click="target = 'others'">退出其他所有设备</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
  <Dialog :open="!!target" @update:open="value => { if (!value && !saving) target = undefined }">
    <DialogContent class="sm:max-w-sm">
      <DialogHeader>
        <DialogTitle>{{ target === 'others' ? '退出其他所有设备？' : '退出该设备？' }}</DialogTitle>
        <DialogDescription class="break-words">
          {{ target === 'others' ? '仅保留当前设备的登录状态，其他设备需要重新登录。' : target?.current ? '将退出当前设备并返回登录页。' : target?.name + '（' + (target?.ip || '未知 IP') + '）将需要重新登录。' }}
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline" :disabled="saving" @click="target = undefined">取消</Button>
        <Button variant="destructive" :disabled="saving" @click="confirm"><Spinner v-if="saving" />确认退出</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
