<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { IconDeviceMobile, IconQrcode, IconRefresh, IconWifi, IconWorld } from '@tabler/icons-vue'
import { useMobile, mobileBridge } from '@/stores/mobile'
import { useWorkspaces } from '@/stores/workspaces'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import QrCode from '@/components/QrCode.vue'

const mobile = useMobile()
const spaces = useWorkspaces()
const addresses = ref<{name: string, address: string}[]>([])
const current = computed(() => mobile.current)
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
    if (!addresses.value.length) error.value = '未找到局域网地址，请将电脑和手机连接到同一网络。'
  })
}
watch(() => mobile.open, visible => {
  clearInterval(timer)
  if (visible) {
    now.value = Date.now()
    timer = window.setInterval(() => { now.value = Date.now() }, 1000)
    if (!current.value) prepare()
  } else if (current.value && current.value.phase !== 'active') void mobileBridge?.close()
})
onUnmounted(() => clearInterval(timer))
</script>

<template>
  <Dialog v-model:open="mobile.open">
    <DialogContent class="max-h-[90dvh] gap-6 overflow-y-auto rounded-2xl sm:max-w-[408px]">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2"><IconDeviceMobile class="size-5" />手机控制</DialogTitle>
        <DialogDescription class="sr-only">用 Cognia 手机端扫码配对，管理已授权的手机。</DialogDescription>
      </DialogHeader>
      <template v-if="!current">
        <div v-if="addresses.length" class="flex items-center gap-3 text-sm">
          <div class="grid size-10 shrink-0 place-items-center rounded-full bg-muted">
            <IconWorld v-if="addresses[0]!.name === '公网'" class="size-5" />
            <IconWifi v-else class="size-5" />
          </div>
          <div class="flex-1 space-y-1">
            <template v-if="addresses[0]!.name === '公网'">
              <p class="font-medium">公网连接</p>
              <p class="text-muted-foreground">手机可使用移动网络连接。</p>
            </template>
            <template v-else>
              <p class="font-medium">局域网连接</p>
              <p class="text-muted-foreground">请连接同一局域网，断开 Wi-Fi 后不可用。</p>
            </template>
          </div>
        </div>
        <Button v-if="addresses.length || busy" class="h-10" :disabled="busy || !addresses.length || !spaces.visible.length"
          @click="attempt(() => mobileBridge!.open(spaces.account))">
          <IconQrcode />{{ busy ? '准备中…' : '生成配对二维码' }}
        </Button>
        <Button v-else variant="outline" @click="prepare"><IconRefresh />刷新网络</Button>
      </template>
      <div v-else class="grid justify-items-center gap-3 text-center text-sm">
        <template v-if="current.phase === 'qr'">
          <p>用 Cognia 手机端扫码，电脑需保持运行</p>
          <QrCode :value="current.qr!" :size="312" />
          <span class="text-muted-foreground">二维码 {{ remaining }} 秒后失效，请勿转发</span>
        </template>
        <template v-else-if="current.phase === 'pending'">
          <p>请核对 {{ current.device }} 手机上的验证码</p>
          <strong class="font-mono text-3xl tracking-widest">{{ current.code }}</strong>
          <p class="text-muted-foreground">{{ remaining }} 秒后失效</p>
          <div class="space-y-2 text-left leading-relaxed">
            <p>允许手机查看所有未归档项目的对话、传输文件和执行命令。{{ current.remember ? '此手机将自动重连，直到撤销授权。' : '本次授权有效期为 8 小时。' }}</p>
            <details class="text-muted-foreground">
              <summary class="cursor-pointer">权限详情</summary>
              <p class="mt-2">新任务默认在当前工作空间运行。手机可按桌面策略切换审批模式，命令可能访问文件或网络。提权和直接访问工作空间外路径需在电脑确认。</p>
            </details>
          </div>
        </template>
        <template v-else>
          <p class="flex items-center gap-2"><span class="size-2 rounded-full bg-emerald-500" />{{ current.device }} 已授权</p>
          <p class="text-muted-foreground">{{ current.reconnecting ? '正在恢复连接…' : current.remember ? '电脑上线后，手机将自动连接。' : new Date(current.expires).toLocaleString() + ' 到期' }}</p>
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
