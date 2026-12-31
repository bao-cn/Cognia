<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { toast } from 'vue-sonner'
import { oauthClients, type ClientType, type IssuedClient, type OAuthClient } from '@/api/oauth-clients'
import { scopeLabels, type Scope } from '@/api/mcp'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

const props = defineProps<{ app?: OAuthClient; editable: boolean }>()
const emit = defineEmits<{ close: []; saved: [issued?: IssuedClient] }>()
const clientType = ref<ClientType>(props.app?.clientType ?? 'PUBLIC')
const name = ref(props.app?.clientName ?? '')
const callbacks = ref(props.app?.redirectUris.join('\n') ?? '')
const enabled = ref(props.app?.enabled ?? true)
const scopes = Object.keys(scopeLabels) as Scope[]
const checked = ref<Partial<Record<Scope, boolean>>>(
  Object.fromEntries((props.app?.scopes ?? ['channels:read']).map(s => [s, true])),
)
const selected = computed(() => scopes.filter(s => checked.value[s]))
const urls = computed(() => callbacks.value.split(/\r?\n/).map(url => url.trim()).filter(Boolean))
const impact = computed(() => {
  if (!props.app?.enabled) return ''
  if (!enabled.value) return '停用后，该客户端的全部授权将立即撤销。重新启用后，用户需再次授权。'
  if (props.app.redirectUris.some(url => !urls.value.includes(url)) || props.app.scopes.some(s => !checked.value[s]))
    return '移除回调地址或权限会立即撤销使用这些配置的授权。其他授权保持有效。'
  return ''
})
const saving = ref(false)
const error = ref('')
const invalid = ref('')
function validUrl(value: string) {
  if (!/^(https?):\/\/[!-~]+$/.test(value) || value.length > 2048 || /[#\\]/.test(value)) return false
  try {
    const url = new URL(value)
    return !url.username && !url.password && url.port !== '0'
      && (url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  } catch { return false }
}
function fail(field: string, message: string) {
  invalid.value = field
  error.value = message
  void nextTick(() => document.getElementById(field)?.focus())
}
async function save() {
  if (saving.value || !props.editable) return
  invalid.value = error.value = ''
  if (!name.value.trim() || /[\p{Cc}\p{Cf}]/u.test(name.value))
    return fail('client-name', '请填写应用名称，不能包含控制字符。')
  if (!urls.value.length || urls.value.length > 8 || new Set(urls.value).size !== urls.value.length)
    return fail('client-urls', '请填写 1 至 8 个不同的回调地址，每行一个。')
  const bad = urls.value.findIndex(url => !validUrl(url))
  if (bad >= 0) return fail('client-urls', '第 ' + (bad + 1) + ' 个地址无效，请检查协议、域名和路径。')
  if (!selected.value.length) return fail('client-scope-0', '请至少选择一项授权范围。')
  saving.value = true
  const draft = { clientType: clientType.value, clientName: name.value.trim(), redirectUris: urls.value, enabled: enabled.value,
    scopes: selected.value, revision: props.app?.revision }
  try {
    if (props.app) await oauthClients.update(props.app.clientId, draft)
    else {
      const issued = await oauthClients.create(draft)
      if (issued.clientSecret) {
        emit('saved', issued)
        return
      }
    }
    toast.success(props.app ? '客户端配置已更新' : '已创建客户端，可从应用列表复制客户端 ID', { position: 'top-center' })
    emit('saved')
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存失败，请重试'
  } finally { saving.value = false }
}
</script>

<template>
  <Dialog open @update:open="open => { if (!open && !saving) emit('close') }">
    <DialogContent class="max-h-[90dvh] min-w-0 overflow-y-auto overscroll-contain motion-reduce:animate-none sm:max-w-xl"
      :show-close-button="!saving">
      <DialogHeader>
        <DialogTitle>{{ !app ? '创建客户端' : editable ? '编辑客户端' : '查看客户端' }}</DialogTitle>
        <DialogDescription>两种客户端都使用授权码和 PKCE S256。创建后无法更改类型。</DialogDescription>
      </DialogHeader>
      <form class="grid min-w-0 gap-5" @submit.prevent="save">
        <div v-if="app" class="grid gap-1 text-xs text-muted-foreground">
          客户端 ID
          <code class="select-all break-all text-foreground">{{ app.clientId }}</code>
        </div>
        <fieldset class="grid min-w-0 gap-4" :disabled="!editable || saving">
          <div class="grid min-w-0 gap-2">
            <Label for="client-type">客户端类型</Label>
            <Select v-model="clientType" :disabled="!!app || !editable || saving">
              <SelectTrigger id="client-type" class="w-full" aria-describedby="type-hint"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="PUBLIC">公开客户端</SelectItem>
                <SelectItem value="CONFIDENTIAL">机密客户端</SelectItem>
              </SelectContent>
            </Select>
            <p id="type-hint" class="text-xs leading-5 text-muted-foreground">
              <template v-if="clientType === 'PUBLIC'">适用于浏览器、桌面或移动应用。只生成 Client ID，无需密钥。</template>
              <template v-else>适用于能安全保存密钥的服务端应用。Client Secret 仅在创建或重置时显示一次。</template>
            </p>
          </div>
          <div class="grid gap-2">
            <Label for="client-name">应用名称</Label>
            <Input id="client-name" v-model="name" maxlength="100" placeholder="例如 团队文档同步"
              :aria-invalid="invalid === 'client-name'" :aria-describedby="invalid === 'client-name' ? 'client-error' : undefined" />
          </div>
          <div class="grid gap-2">
            <Label for="client-urls">回调地址</Label>
            <Textarea id="client-urls" v-model="callbacks" :spellcheck="false" rows="3" class="max-h-48 font-mono"
              placeholder="https://example.com/oauth/callback" :aria-invalid="invalid === 'client-urls'"
              :aria-describedby="invalid === 'client-urls' ? 'client-hint client-error' : 'client-hint'" />
            <p id="client-hint" class="text-xs leading-5 text-muted-foreground">每行一个，最多 8 个。地址须完全匹配，不含片段或账号信息。请使用 HTTPS，本机回调可使用 HTTP。</p>
          </div>
          <fieldset class="grid min-w-0 gap-3">
            <legend class="mb-2 text-sm font-medium">允许申请的授权范围</legend>
            <label v-for="(scope, index) in scopes" :key="scope" class="flex items-start gap-3 text-sm">
              <Checkbox :id="'client-scope-' + index" v-model="checked[scope]" class="mt-0.5"
                :disabled="!editable || saving" :aria-describedby="invalid === 'client-scope-0' ? 'client-error' : undefined" />
              <span>{{ scopeLabels[scope] }}<code class="block text-xs text-muted-foreground">{{ scope }}</code></span>
            </label>
          </fieldset>
          <div class="flex items-center justify-between gap-3 border-t pt-4">
            <Label for="client-enabled">启用客户端</Label>
            <Switch id="client-enabled" v-model="enabled" :disabled="!editable || saving" />
          </div>
        </fieldset>
        <p v-if="impact" role="status" class="text-sm text-destructive">{{ impact }}</p>
        <p v-if="error" id="client-error" role="alert" class="text-sm text-destructive">{{ error }}</p>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="saving" @click="emit('close')">{{ editable ? '取消' : '关闭' }}</Button>
          <Button v-if="editable" type="submit" :variant="impact ? 'destructive' : 'default'" :disabled="saving">
            {{ saving ? '保存中…' : !app ? '创建客户端' : impact ? '保存并撤销相关授权' : '保存更改' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
