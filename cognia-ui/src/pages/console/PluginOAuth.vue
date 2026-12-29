<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { IconPlug, IconRefresh, IconSettings } from '@tabler/icons-vue'
import { oauthApi, type AdminOAuthProvider, type PluginOAuthSetting } from '@/api/oauth'
import { useUserStore } from '@/stores/user'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Spinner } from '@/components/ui/spinner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import github from '@/assets/plugins/github.svg'
import githubDark from '@/assets/plugins/github-dark.svg'
import drive from '@/assets/plugins/drive.png'
import onedrive from '@/assets/plugins/onedrive.svg'

const names = { github: 'GitHub', drive: 'Google Drive', onedrive: 'OneDrive' }
const logos = { github, drive, onedrive }
const loginCodes = { github: 'GITHUB', drive: 'GOOGLE', onedrive: '' }
const user = useUserStore()
const editable = computed(() => user.hasPermission('settings:update'))
const data = ref<PluginOAuthSetting[]>([])
const logins = ref<AdminOAuthProvider[]>([])
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const form = ref<PluginOAuthSetting>()
const secret = ref('')
const clearSecret = ref(false)
const login = computed(() => form.value && source(form.value))
const loginReady = computed(() => login.value?.enabled && login.value.clientId && login.value.clientSecretConfigured)
const origin = window.location.protocol.startsWith('http') ? window.location.origin : ''
function source(item:PluginOAuthSetting) {
  return logins.value.find(p => p.code === loginCodes[item.provider])
}
async function load() {
  loading.value = true
  error.value = ''
  try { [data.value, logins.value] = await Promise.all([oauthApi.plugins(),oauthApi.adminProviders()]) }
  catch (e) { error.value = e instanceof Error ? e.message : '无法读取插件授权配置' }
  finally { loading.value = false }
}
function edit(item:PluginOAuthSetting) {
  const preset = source(item)
  const redirectUri = item.redirectUri || (origin && preset ? origin + '/oauth/callback?provider=' + preset.code : '')
  form.value = {...item, redirectUri}
  secret.value = ''
  clearSecret.value = false
}
function close() {
  form.value = undefined
  secret.value = ''
}
async function save() {
  const item = form.value
  if (!item || saving.value || !editable.value) return
  saving.value = true
  try {
    const {provider, enabled, reuseLogin, clientId, tenant, redirectUri, scope} = item
    const saved = await oauthApi.updatePlugin(provider, {enabled, reuseLogin, clientId, tenant, redirectUri, scope,
      clientSecret: !reuseLogin && !clearSecret.value ? secret.value || undefined : undefined,
      clearSecret: !reuseLogin && clearSecret.value})
    data.value = data.value.map(row => row.provider === provider ? saved : row)
    close()
    toast.success('已保存插件授权配置')
  } catch (e) { toast.error(e instanceof Error ? e.message : '保存失败') }
  finally { saving.value = false }
}
onMounted(load)
</script>

<template>
  <div class="flex flex-col gap-5 p-4 md:p-6">
    <header class="flex flex-wrap items-center gap-3">
      <div class="mr-auto space-y-1">
        <h1 class="flex items-center gap-2 text-xl font-semibold"><IconPlug class="size-5 text-muted-foreground" />插件授权</h1>
        <p class="text-sm text-muted-foreground">管理桌面插件使用的 OAuth 应用。每位用户连接时单独授权。</p>
      </div>
      <Button as-child variant="outline" size="sm"><RouterLink to="/console/system/oauth">登录方式</RouterLink></Button>
      <Button variant="outline" size="sm" :disabled="loading" @click="load"><IconRefresh />刷新</Button>
    </header>
    <div v-if="loading" class="grid h-40 place-items-center"><Spinner /></div>
    <Alert v-else-if="error" variant="destructive"><AlertDescription>{{ error }}</AlertDescription></Alert>
    <div v-else class="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
      <section v-for="item in data" :key="item.provider" class="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-5">
        <header class="flex items-center gap-3">
          <img :src="logos[item.provider]" alt="" class="size-7 object-contain" :class="item.provider==='github' && 'dark:hidden'" />
          <img v-if="item.provider==='github'" :src="githubDark" alt="" class="hidden size-7 dark:block" />
          <h2 class="flex-1 font-semibold">{{ names[item.provider] }}</h2>
          <Badge :variant="!item.enabled ? 'secondary' : item.ready ? 'default' : 'destructive'">{{ !item.enabled ? '未启用' : item.ready ? '已启用' : '配置异常' }}</Badge>
        </header>
        <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm [&_dt]:text-muted-foreground">
          <dt>应用来源</dt><dd>{{ item.reuseLogin ? '复用 ' + source(item)?.name + ' 登录' : '独立应用' }}</dd>
          <dt>Client ID</dt><dd class="truncate font-mono text-xs">{{ (item.reuseLogin ? source(item)?.clientId : item.clientId) || '未配置' }}</dd>
          <dt>授权范围</dt><dd class="line-clamp-3 break-all text-xs leading-5">{{ item.scope || item.defaultScope }}</dd>
        </dl>
        <Button class="mt-auto self-start" variant="outline" size="sm" @click="edit(item)"><IconSettings />{{ editable ? '配置' : '查看' }}</Button>
      </section>
    </div>
    <p class="text-sm leading-6 text-muted-foreground">飞书、Notion、Linear 和 Jira 会自动注册 OAuth 应用。钉钉使用个人专属的 MCP 连接地址，在客户端配置。draw.io、PlantUML 和 Mermaid 无需登录。</p>
    <Dialog :open="!!form" @update:open="value => { if (!value && !saving) close() }">
      <DialogContent v-if="form" class="max-h-[88vh] overflow-y-auto sm:max-w-lg" :show-close-button="!saving">
        <DialogHeader><DialogTitle>{{ names[form.provider] }} 插件授权</DialogTitle>
          <DialogDescription>应用和权限范围的变更将在下次授权时生效。已签发的令牌需在第三方平台撤销。</DialogDescription>
        </DialogHeader>
        <form class="grid gap-5" @submit.prevent="save">
          <fieldset class="grid min-w-0 gap-4" :disabled="saving || !editable">
            <div class="flex items-center justify-between"><Label for="plugin-enabled">允许用户连接</Label><Switch id="plugin-enabled" v-model="form.enabled" :disabled="!editable || saving" /></div>
            <Tabs v-if="form.provider !== 'onedrive'" :model-value="form.reuseLogin ? 'login' : 'own'" @update:model-value="v => { if (form) form.reuseLogin = v === 'login' }">
              <TabsList class="grid w-full grid-cols-2"><TabsTrigger value="own" :disabled="!editable">独立应用</TabsTrigger><TabsTrigger value="login" :disabled="!editable">复用第三方登录</TabsTrigger></TabsList>
            </Tabs>
            <template v-if="form.reuseLogin">
              <Alert v-if="!loginReady"><AlertDescription>请先在「登录方式」启用 {{ login?.name }} 并配置应用 ID 和密钥。</AlertDescription></Alert>
              <p v-else class="break-all text-sm">使用 {{ login?.name }} 登录应用 <code>{{ login?.clientId }}</code>。插件授权范围独立设置。</p>
              <div class="grid gap-2"><Label for="plugin-redirect">网页登录回调地址</Label>
                <Input v-if="login?.redirectUri" id="plugin-redirect" :model-value="login.redirectUri" readonly />
                <Input v-else id="plugin-redirect" v-model.trim="form.redirectUri" type="url" :required="form.enabled" :placeholder="'https://站点域名/oauth/callback?provider=' + loginCodes[form.provider]" />
                <p class="text-xs text-muted-foreground">需与平台登记的本站登录回调地址完全一致。授权后浏览器会返回本机客户端。</p>
              </div>
            </template>
            <template v-else>
              <div class="grid gap-2"><Label for="plugin-client">Client ID</Label><Input id="plugin-client" v-model.trim="form.clientId" :required="form.enabled" autocomplete="off" /></div>
              <div v-if="form.provider==='onedrive'" class="grid gap-2"><Label for="plugin-tenant">Microsoft Entra 租户 ID</Label><Input id="plugin-tenant" v-model.trim="form.tenant" :required="form.enabled" /></div>
              <div v-else class="grid gap-2"><Label for="plugin-secret">Client Secret</Label>
                <Input id="plugin-secret" v-model="secret" type="password" :disabled="clearSecret" autocomplete="new-password" :placeholder="form.secretConfigured ? '已配置，留空保留原密钥' : '仅在服务端加密保存'" />
                <label v-if="form.secretConfigured" class="flex items-center gap-2 text-xs"><input v-model="clearSecret" type="checkbox" />清除已保存的密钥</label>
              </div>
              <p class="text-xs text-muted-foreground">使用支持本机回调的应用，回调地址为 <code>http://127.0.0.1/</code>，端口由客户端动态分配。</p>
            </template>
            <p v-if="form.provider==='drive'" class="text-xs leading-5 text-muted-foreground">请为 Google 应用启用 Drive MCP 和 AI 代理用途。登录应用不支持该选项时，请使用独立桌面应用。</p>
            <div class="grid gap-2"><Label for="plugin-scope">授权范围</Label><Input id="plugin-scope" v-model.trim="form.scope" placeholder="留空使用默认范围，多个权限以空格分隔" />
              <p class="break-all text-xs leading-5 text-muted-foreground">默认范围为 {{ form.defaultScope }}</p></div>
          </fieldset>
          <DialogFooter><Button type="button" variant="outline" :disabled="saving" @click="close">关闭</Button>
            <Button v-if="editable" type="submit" :disabled="saving || form.enabled && form.reuseLogin && !loginReady"><Spinner v-if="saving" />保存</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>
</template>
