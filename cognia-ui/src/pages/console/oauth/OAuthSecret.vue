<script setup lang="ts">
import { ref } from 'vue'
import { IconCopy } from '@tabler/icons-vue'
import { oauthClients, type IssuedClient } from '@/api/oauth-clients'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const props = defineProps<{ app: IssuedClient }>()
const emit = defineEmits<{ close: []; reset: [] }>()
const secret = ref(props.app.clientSecret)
const visible = ref(false)
const revoke = ref(false)
const saving = ref(false)
const error = ref('')
const copied = ref('')

function close() {
  if (saving.value) return
  secret.value = undefined
  emit('close')
}
async function reset() {
  if (saving.value || secret.value) return
  saving.value = true
  error.value = ''
  try {
    const issued = await oauthClients.resetSecret(props.app, revoke.value)
    secret.value = issued.clientSecret
    emit('reset')
  } catch (e) {
    error.value = e instanceof Error ? e.message : '重置失败，请刷新后重试'
  } finally { saving.value = false }
}
async function copy(value: string, label: string) {
  error.value = copied.value = ''
  try {
    await navigator.clipboard.writeText(value)
    copied.value = '已复制 ' + label
  } catch {
    error.value = label === 'Client Secret' && !visible.value
      ? '无法访问剪贴板，请点击「显示」后手动复制密钥。'
      : '无法访问剪贴板，请选中内容手动复制。'
  }
}
</script>

<template>
  <Dialog open @update:open="open => { if (!open && !secret) close() }">
    <DialogContent class="min-w-0 max-h-[90dvh] overflow-y-auto overscroll-contain motion-reduce:animate-none"
      :show-close-button="!secret && !saving" @interact-outside="event => { if (secret || saving) event.preventDefault() }"
      @escape-key-down="event => { if (secret || saving) event.preventDefault() }">
      <DialogHeader>
        <DialogTitle>{{ secret ? (app.clientSecret ? '机密客户端已创建' : '客户端密钥已重置') : '重置客户端密钥？' }}</DialogTitle>
        <DialogDescription class="break-all">
          <bdi data-i18n-skip>{{ app.clientName }}</bdi> ·
          <template v-if="secret">请将密钥保存到服务端的密钥管理工具。关闭后无法再次查看。</template>
          <template v-else>旧密钥和未完成的授权立即失效。Client ID 保持不变，请及时更新应用的服务端配置。</template>
        </DialogDescription>
      </DialogHeader>
      <div class="grid min-w-0 gap-1">
        <div class="flex flex-wrap items-center justify-between gap-1 text-sm font-medium">
          Client ID
          <Button v-if="secret" variant="ghost" size="sm" aria-label="复制 Client ID" @click="copy(app.clientId, 'Client ID')">
            <IconCopy />复制
          </Button>
        </div>
        <code data-i18n-skip dir="ltr" class="select-all break-all rounded-md bg-muted p-3 text-xs">{{ app.clientId }}</code>
      </div>
      <template v-if="secret">
        <div class="grid min-w-0 gap-1">
          <div class="flex flex-wrap items-center justify-between gap-1 text-sm font-medium">
            Client Secret
            <div class="flex gap-1">
              <Button variant="ghost" size="sm" :aria-pressed="visible" @click="visible = !visible">{{ visible ? '隐藏' : '显示' }}</Button>
              <Button variant="ghost" size="sm" aria-label="复制 Client Secret" @click="copy(secret, 'Client Secret')"><IconCopy />复制</Button>
            </div>
          </div>
          <code data-i18n-skip dir="ltr" class="select-all break-all rounded-md bg-muted p-3 text-xs">{{ visible ? secret : '••••••••••••••••••••••••' }}</code>
        </div>
        <p role="status" class="min-h-5 text-sm text-muted-foreground">{{ copied }}</p>
      </template>
      <div v-else class="grid gap-2">
        <label class="flex items-start gap-2 text-sm font-medium">
          <Checkbox v-model="revoke" class="mt-0.5" :disabled="saving" />同时撤销该客户端的全部用户授权
        </label>
        <p class="text-sm text-muted-foreground">{{ revoke ? '所有访问令牌和刷新令牌将立即失效，用户需重新授权。' : '保留已有授权和访问令牌。刷新令牌时必须使用新密钥。' }}</p>
      </div>
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <DialogFooter>
        <Button v-if="secret" @click="close">已保存密钥，关闭</Button>
        <template v-else>
          <Button variant="outline" :disabled="saving" @click="close">取消</Button>
          <Button variant="destructive" :disabled="saving" @click="reset">{{ revoke ? '重置密钥并撤销全部授权' : '确认重置密钥' }}</Button>
        </template>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
