<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { IconCheck, IconCopy } from '@tabler/icons-vue'
import { scopeLabels } from '@/api/mcp'
import { oauthClients, type ConnectionGuide, type OAuthClient } from '@/api/oauth-clients'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

const props = defineProps<{ app?: OAuthClient }>()
defineEmits<{ close: [] }>()
const guide = ref<ConnectionGuide>()
const error = ref('')
const tab = ref<string>(props.app?.clientType ?? 'scopes')
const copied = ref('')
const feedback = ref('')
const scopes = computed(() => props.app?.scopes ?? guide.value?.scopes ?? [])
const addresses = computed(() => guide.value ? [
  { name: 'MCP Server', url: guide.value.resource },
  { name: 'OAuth 授权地址', url: guide.value.authorizationEndpoint },
  { name: '令牌地址', url: guide.value.tokenEndpoint },
] : [])
const confidential = computed(() => tab.value === 'CONFIDENTIAL')
const example = computed(() => {
  const app = props.app
  // This is a field mapping, not a vendor-specific client import format.
  return JSON.stringify({
    transport: 'streamable-http',
    url: guide.value?.resource,
    oauth: {
      authorization_endpoint: guide.value?.authorizationEndpoint,
      token_endpoint: guide.value?.tokenEndpoint,
      client_id: app?.clientId ?? '<CLIENT_ID>',
      ...(confidential.value && { client_secret: '${COGNIA_CLIENT_SECRET}' }),
      token_endpoint_auth_method: confidential.value ? 'client_secret_basic' : 'none',
      redirect_uri: app?.redirectUris[0] ?? (confidential.value
        ? 'https://app.example.com/oauth/callback' : 'http://127.0.0.1:43215/callback'),
      response_type: 'code',
      code_challenge_method: 'S256',
      resource: guide.value?.resource,
      scope: app ? scopes.value.join(' ') : 'channels:read',
    },
  }, null, 2)
})

async function load() {
  error.value = ''
  try { guide.value = await oauthClients.guide() }
  catch (e) { error.value = e instanceof Error ? e.message : '无法加载接入信息' }
}
onMounted(load)

async function copy(label: string, value: string) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = label
    feedback.value = '已复制' + label
  } catch {
    copied.value = ''
    feedback.value = '无法访问剪贴板，请选中内容手动复制。'
  }
}
</script>

<template>
  <Dialog open @update:open="open => { if (!open) $emit('close') }">
    <DialogContent class="flex max-h-[90dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
      <DialogHeader class="border-b px-5 py-4 pe-12 text-start">
        <DialogTitle class="break-all">MCP 接入指南<template v-if="app"> · <bdi data-i18n-skip>{{ app.clientName }}</bdi></template></DialogTitle>
        <DialogDescription>选择 Streamable HTTP 和 OAuth。支持自动发现的客户端可直接填写 MCP Server 地址。</DialogDescription>
      </DialogHeader>
      <div class="min-w-0 space-y-5 overflow-y-auto overscroll-contain p-5">
        <div v-if="error" role="alert" class="flex items-center justify-between gap-2 text-sm">
          {{ error }}<Button variant="outline" size="sm" @click="load">重试</Button>
        </div>
        <p v-else-if="!guide" role="status" class="text-sm text-muted-foreground">正在加载接入信息…</p>
        <template v-else>
          <p v-if="app && !app.enabled" class="text-sm text-destructive">当前客户端已停用，启用后才能授权。</p>
          <dl class="divide-y rounded-lg border px-3">
            <div v-for="{ name, url } in addresses" :key="name" class="flex flex-col gap-y-1 py-2 sm:flex-row sm:items-center">
              <dt class="guide-label shrink-0 text-sm font-medium">{{ name }}</dt>
              <dd class="flex min-w-0 flex-1 items-center justify-between gap-2">
                <code class="select-all break-all text-xs leading-5" dir="ltr" data-i18n-skip>{{ url }}</code>
                <Button variant="ghost" size="icon-sm" :aria-label="'复制' + name" :title="'复制' + name" @click="copy(name, url)">
                  <IconCheck v-if="copied === name" /><IconCopy v-else />
                </Button>
              </dd>
            </div>
          </dl>
          <Tabs v-model="tab" @update:model-value="copied = feedback = ''">
            <TabsList class="h-auto w-full flex-wrap" aria-label="接入信息">
              <TabsTrigger value="scopes">授权范围</TabsTrigger>
              <TabsTrigger v-if="!app || app.clientType === 'PUBLIC'" value="PUBLIC">公开客户端</TabsTrigger>
              <TabsTrigger v-if="!app || app.clientType === 'CONFIDENTIAL'" value="CONFIDENTIAL">机密客户端</TabsTrigger>
            </TabsList>
            <TabsContent value="scopes">
              <div class="flex flex-wrap items-center justify-between gap-2 py-1">
                <h3 class="text-sm font-medium">{{ app ? '允许申请的权限' : '服务支持的权限' }}</h3>
                <Button variant="outline" size="sm" @click="copy('授权范围', scopes.join(' '))"><IconCopy />复制授权范围</Button>
              </div>
              <ul class="divide-y">
                <li v-for="scope in scopes" :key="scope" class="flex items-center gap-2 py-2">
                  <div class="flex min-w-0 flex-1 flex-col gap-y-1 sm:flex-row sm:items-center">
                    <code class="scope-name shrink-0 select-all text-xs" data-i18n-skip>{{ scope }}</code>
                    <span class="text-sm text-muted-foreground">{{ scopeLabels[scope] }}</span>
                  </div>
                  <Button variant="ghost" size="icon-sm"
                    :aria-label="'复制 ' + scope" :title="'复制 ' + scope" @click="copy(scope, scope)">
                    <IconCheck v-if="copied === scope" /><IconCopy v-else />
                  </Button>
                </li>
              </ul>
              <p class="mt-2 text-xs leading-5 text-muted-foreground">多个范围用空格分隔。用户可进一步缩减权限，以令牌返回的 scope 为准。MCP 不提供对话或模型调用。</p>
            </TabsContent>
            <TabsContent v-if="tab !== 'scopes'" :key="tab" :value="tab" class="min-w-0 space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2 py-1">
                <h3 class="text-sm font-medium">OAuth 授权码 + PKCE S256</h3>
                <Button variant="outline" size="sm" @click="copy('配置示例', example)">
                  <IconCheck v-if="copied === '配置示例'" /><IconCopy v-else />复制配置示例
                </Button>
              </div>
              <p class="text-sm text-muted-foreground">
                <template v-if="confidential">仅供服务端使用。将密钥保存在服务端，换码、刷新和撤销时使用 HTTP Basic。示例中的密钥是环境变量占位符。</template>
                <template v-else>适用于浏览器和桌面应用。使用 Client ID，无需密钥。支持动态注册的客户端也可自动获取 ID。</template>
              </p>
              <pre data-i18n-skip dir="ltr" class="select-all whitespace-pre-wrap break-all rounded-lg bg-muted p-3 font-mono text-xs leading-5">{{ example }}</pre>
              <p class="text-xs leading-5 text-muted-foreground">请按客户端实际字段填写。{{ app ? '示例使用首个已登记的回调地址。' : '请替换 Client ID，并在应用中登记完全一致的回调地址。' }}每次授权都需生成新的 state 和 PKCE 验证码。</p>
            </TabsContent>
          </Tabs>
        </template>
      </div>
      <div role="status" aria-live="polite" class="border-t px-5 py-3 text-xs text-muted-foreground">{{ feedback || '只申请需要的权限。请勿把客户端密钥发给 MCP Server。' }}</div>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
@media (min-width: 40rem) {
  .guide-label { width: 8rem; }
  .scope-name { width: 11rem; }
}
</style>
