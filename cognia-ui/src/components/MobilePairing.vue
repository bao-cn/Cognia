<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { IconDeviceMobile, IconRefresh } from '@tabler/icons-vue'
import { useMobile, mobileBridge } from '@/stores/mobile'
import { useWorkspaces } from '@/stores/workspaces'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import QrCode from '@/components/QrCode.vue'

const mobile = useMobile()
const spaces = useWorkspaces()
const addresses = ref<{name: string, address: string}[]>([])
const address = ref('')
const workspace = ref('')
const current = computed(() => mobile.current)
const name = computed(() => spaces.visible.find(s => s.id === (current.value?.workspace ?? workspace.value))?.name)
const error = ref('')
const busy = ref(false)
const now = ref(Date.now())
const remaining = computed(() => Math.max(0, Math.ceil(((current.value?.expires ?? 0) - now.value) / 1000)))
let timer: number | undefined
async function attempt(action: () => Promise<void>) {
  busy.value = true
  error.value = ''
  try { await action() }
  catch (e) { error.value = e instanceof Error ? e.message.replace(/^.*?Error: /, '') : '电脑连接失败，请重试' }
  finally { busy.value = false }
}
function prepare() {
  void attempt(async () => {
    addresses.value = await mobileBridge!.addresses()
    address.value = addresses.value[0]?.address ?? ''
    workspace.value = spaces.space?.id ?? 'default'
    if (!address.value) error.value = '未找到局域网地址，请将电脑和手机连接到同一网络。'
  })
}
watch(() => mobile.open, visible => {
  clearInterval(timer)
  if (visible) {
    now.value = Date.now()
    timer = window.setInterval(() => { now.value = Date.now() }, 1000)
    if (!current.value) prepare()
  } else if (current.value?.phase !== 'active') void mobileBridge?.close()
})
onUnmounted(() => clearInterval(timer))
</script>

<template>
  <Dialog v-model:open="mobile.open">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2"><IconDeviceMobile class="size-5" />手机控制</DialogTitle>
        <DialogDescription>用 Cognia 手机端扫码，自动配置后端地址。电脑需保持运行。</DialogDescription>
      </DialogHeader>
      <template v-if="!current">
        <div class="grid gap-2 text-sm">
          <label for="mobile-network">连接网络</label>
          <div class="flex gap-2">
            <Select v-model="address">
              <SelectTrigger id="mobile-network" class="flex-1"><SelectValue placeholder="请选择网络" /></SelectTrigger>
              <SelectContent><SelectItem v-for="a in addresses" :key="a.address" :value="a.address">{{ a.name }} · {{ a.address }}</SelectItem></SelectContent>
            </Select>
            <Button variant="outline" size="icon" :disabled="busy" aria-label="刷新网络" @click="prepare"><IconRefresh /></Button>
          </div>
          <label for="mobile-workspace" class="mt-2">允许访问的工作空间</label>
          <Select v-model="workspace">
            <SelectTrigger id="mobile-workspace" class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem v-for="s in spaces.visible" :key="s.id" :value="s.id">{{ s.name }}</SelectItem></SelectContent>
          </Select>
        </div>
        <p class="text-sm text-muted-foreground">手机可以查看当前工作空间的运行进度，并下发、引导或停止自己的任务。新任务使用请求批准模式。</p>
        <Button :disabled="busy || !address || !name" @click="attempt(() => mobileBridge!.open(address, spaces.account, workspace))">
          {{ busy ? '准备中…' : '生成配对二维码' }}
        </Button>
      </template>
      <div v-else class="grid justify-items-center gap-3 rounded-xl border p-4 text-center text-sm">
        <span class="font-medium">{{ name }}</span>
        <template v-if="current.phase === 'qr'">
          <QrCode :value="current.qr!" :size="244" />
          <span class="text-muted-foreground">二维码 {{ remaining }} 秒后失效，请勿转发</span>
        </template>
        <template v-else-if="current.phase === 'pending'">
          <p>{{ current.device }} 请求连接，请核对手机上的验证码</p>
          <strong class="font-mono text-3xl tracking-widest">{{ current.code }}</strong>
          <p class="text-muted-foreground">此手机可在 8 小时内下发任务并批准普通命令。命令可能访问其他文件或网络。提权和直接访问工作空间外路径仍需在电脑上确认。剩余 {{ remaining }} 秒。</p>
        </template>
        <template v-else>
          <p class="flex items-center gap-2"><span class="size-2 rounded-full bg-emerald-500" />{{ current.device }} 已授权</p>
          <p class="text-muted-foreground">{{ new Date(current.expires).toLocaleString() }} 到期。断开后，已下发的任务会继续在电脑上执行。</p>
        </template>
      </div>
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <DialogFooter v-if="current">
        <Button variant="outline" :disabled="busy" @click="attempt(() => mobileBridge!.close())">{{ current.phase === 'active' ? '断开手机' : '取消配对' }}</Button>
        <Button v-if="current.phase === 'pending'" :disabled="busy" @click="attempt(() => mobileBridge!.approve(current!.id))">验证码一致，允许连接</Button>
        <Button v-if="current.phase === 'active'" @click="mobile.open = false">完成</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
