<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import {
  IconPlug, IconPlus, IconSearch,
  IconRefresh, IconTrash, IconAdjustments, IconLock, IconDeviceDesktop,
} from '@tabler/icons-vue'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Spinner } from '@/components/ui/spinner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogFooter, DialogDescription } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useUserStore } from '@/stores/user'
import { managePlugins, supportsAgent } from '@/api/desktop-agent'
import { dingTalkAddress, presets, type Plugin, type PluginInput, type PluginState, type PluginAction } from '@/lib/plugin-catalog'

const logos = import.meta.glob('../assets/plugins/*.{svg,png}', { eager:true, import:'default' }) as Record<string,string>
function logo(id:string) {
  const base = '../assets/plugins/' + id
  return logos[base + '.svg'] ?? logos[base + '.png']
}
const tabs = ['全部','已启用','自定义']
const user = useUserStore()
const account = computed(() => String(user.profile?.id ?? ''))
const desktop = computed(() => supportsAgent && user.hasPermission('chat:use'))
const state = ref<PluginState>()
const filter = ref('全部')
const query = ref('')
const pending = ref('')
const error = ref('')
const loading = ref(false)
const dialog = ref(false)
const removing = ref(false)
const form = ref<PluginInput>(blank())
const args = ref('[]')
const env = ref('')
const active = computed(() => state.value?.plugins.find(p => p.id === form.value.id))
const preset = computed(() => presets.find(p => p.id === (form.value.auth === 'dingtalk' ? 'dingtalk' : form.value.id)))
const dingTalkName = ref('')
const entries = computed(() => {
  const rows = state.value?.plugins ?? []
  const catalog = presets.map(p => {
    const plugin = rows.find(r => r.id === p.id)
    return {...p, name:plugin?.name ?? p.name, plugin}
  })
  for (const plugin of rows) {
    if (catalog.some(p => p.id === plugin.id)) continue
    if (plugin.auth === 'dingtalk') {
      const index = catalog.findIndex(p => p.id === 'dingtalk')
      catalog.splice(index + 1, 0, {...catalog[index]!, id:plugin.id, name:plugin.name, plugin})
      continue
    }
    catalog.push({id:plugin.id, name:plugin.name, category:'自定义', auth:plugin.auth, plugin,
      description:plugin.url ?? plugin.command ?? ''})
  }
  return catalog.filter(p => (filter.value === '全部' || (filter.value === '已启用' ? p.plugin?.enabled : p.category === '自定义'))
    && [p.id,p.name,p.description,p.category,...p.plugin?.tools ?? []].join(' ').toLowerCase().includes(query.value.trim().toLowerCase()))
})
function blank():PluginInput { return {name:'',transport:'http',auth:'none'} }
const iconLoading = ref(false)
const iconInput = ref<HTMLInputElement>()
async function chooseIcon(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || iconLoading.value) return
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024)
    return toast.error('请选择 2 MB 以内的 PNG、JPEG 或 WebP 图片')
  const current = form.value
  iconLoading.value = true
  try {
    const image = await createImageBitmap(file)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 96
      const scale = 96 / Math.max(image.width, image.height)
      const w = image.width * scale, h = image.height * scale
      canvas.getContext('2d')!.drawImage(image, (96 - w) / 2, (96 - h) / 2, w, h)
      if (current === form.value) current.icon = canvas.toDataURL('image/png')
    } finally { image.close() }
  } catch { toast.error('无法读取该图片，请更换图标') }
  finally { iconLoading.value = false }
}
function reset() {
  form.value = blank()
  dingTalkName.value = ''
  error.value = ''
  args.value = '[]'
  env.value = ''
  removing.value = false
}
function show(id?:string, existing?:Plugin, additional = false) {
  reset()
  const item = presets.find(p => p.id === id)
  if (existing) {
    const {name,transport,auth,url,command,icon} = existing
    form.value = {id,name,icon,transport,auth:item?.auth ?? auth,url,command}
    if (auth === 'dingtalk') dingTalkName.value = name.replace(/^钉钉(?: · )?/, '')
    args.value = JSON.stringify(existing.args ?? [])
  } else if (item) form.value = {id,name:item.name,url:item.url,auth:item.auth,transport:item.url ? 'http':'local'}
  if (additional) form.value.id = undefined
  dialog.value = true
  if (!existing && item?.url && item.auth !== 'dingtalk') save()
}
watch(dialog,open => { if (!open) reset() })
let revision = 0
async function send(action:PluginAction, message?:string) {
  const current = ++revision
  pending.value = action.type
  error.value = ''
  try {
    const result = await managePlugins(account.value,action)
    if (current !== revision) return
    state.value = result
    if (message) toast.success(message)
    if (action.type !== 'list' && action.type !== 'test') dialog.value = false
    if (action.type === 'save') { filter.value = '全部'; query.value = '' }
  } catch (e) {
    if (current === revision) error.value = (e instanceof Error ? e.message : '连接失败').replace(/^Error invoking remote method .+?: (?:Error: )?/, '')
  } finally {
    if (current === revision) { pending.value = ''; loading.value = false }
  }
}
watch([account,desktop],() => {
  revision++
  state.value = undefined
  dialog.value = false
  error.value = pending.value = ''
  loading.value = !!account.value && desktop.value
  if (loading.value) void send({type:'list'})
},{immediate:true})
async function cancelConnection() {
  try { await managePlugins(account.value,{type:'cancel'}) }
  catch { toast.error('取消失败，请等待连接超时') }
}
function save() {
  if (iconLoading.value) return
  const input = {...form.value}
  if (input.auth === 'dingtalk') {
    try { input.token = dingTalkAddress(input.token) }
    catch (e) { error.value = (e as Error).message; return }
    input.name = dingTalkName.value.trim() ? '钉钉 · ' + dingTalkName.value.trim() : '钉钉'
  }
  if (input.transport === 'stdio') {
    try {
      input.args = JSON.parse(args.value || '[]')
      input.env = env.value.trim() ? JSON.parse(env.value) : undefined
    } catch { error.value = '请检查参数和环境变量的 JSON 格式'; return }
  }
  void send({type:'save',input}, input.transport === 'stdio' ? '已添加，首次调用时将请求启动权限' : '插件已连接')
}
</script>

<template>
  <section class="flex flex-col gap-4" aria-label="插件目录">
    <div class="flex flex-wrap items-center gap-2">
      <div v-if="desktop" class="inline-flex rounded-lg bg-muted p-1">
        <Button v-for="tab in tabs" :key="tab" variant="ghost" size="sm" class="h-7 text-xs"
          :aria-pressed="tab === filter" :class="tab === filter ? 'bg-background shadow-sm' : 'text-muted-foreground'" @click="filter = tab">{{ tab }}</Button>
      </div>
      <div class="relative min-w-40 flex-1 sm:ml-auto sm:max-w-64">
        <IconSearch class="absolute left-3 top-2.5 size-4 text-muted-foreground" />
        <Input v-model="query" class="pl-9" placeholder="搜索插件或工具" aria-label="搜索插件或工具" />
      </div>
      <Button v-if="desktop" :disabled="!!pending || !state?.allowed" @click="show()"><IconPlus />添加 MCP 服务器</Button>
    </div>
    <p v-if="!desktop" class="flex items-center gap-2 text-sm text-muted-foreground"><IconDeviceDesktop class="size-4" />在桌面客户端连接插件，然后在研究模式中使用。</p>
    <Alert v-else-if="state && !state.allowed"><AlertDescription>管理员已停用插件工具。仍可查看或移除本机配置。</AlertDescription></Alert>
    <Alert v-if="error && !dialog" variant="destructive"><AlertDescription>{{ error }}
      <Button variant="outline" size="sm" @click="send({type:'list'})">刷新</Button></AlertDescription></Alert>
    <div v-if="loading" class="grid h-40 place-items-center"><Spinner /></div>
    <div v-else-if="entries.length" class="grid gap-4 sm:grid-cols-2 min-[1180px]:grid-cols-3">
      <article v-for="entry in entries" :key="entry.id" class="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 transition hover:border-teal-500/40 hover:shadow-sm">
        <div class="flex items-center gap-3">
          <div class="grid size-10 shrink-0 place-items-center rounded-xl" :class="entry.id === 'plantuml' ? 'bg-white' : 'bg-muted/60'">
            <template v-if="entry.id === 'github'">
              <img :src="logo('github')" class="size-7 dark:hidden" alt="" />
              <img :src="logo('github-dark')" class="hidden size-7 dark:block" alt="" />
            </template>
            <img v-else-if="entry.auth === 'dingtalk' || logo(entry.id)" :src="logo(entry.auth === 'dingtalk' ? 'dingtalk' : entry.id)" class="size-8 object-contain" :class="{ 'rounded-lg': entry.id === 'linear' }" alt="" />
            <img v-else-if="entry.plugin?.icon" :src="entry.plugin.icon" class="size-8 rounded-md object-contain" alt="" />
            <IconPlug v-else class="size-6" />
          </div>
          <div class="min-w-0 flex-1">
            <h3 data-i18n-skip class="truncate font-semibold">{{ entry.name }}</h3>
            <p class="text-xs text-muted-foreground">{{ entry.category }} · {{ entry.plugin?.transport === 'stdio' ? 'stdio' : entry.url || entry.plugin?.url ? '远程 MCP' : '本机 MCP' }}</p>
          </div>
          <Switch v-if="entry.plugin" :model-value="entry.plugin.enabled" :aria-label="'启用 ' + entry.name"
            :disabled="!!pending || (!entry.plugin.enabled && (!state?.allowed || entry.plugin.transport === 'stdio' && !state.stdio))"
            @update:model-value="value => send({type:value ? 'enable':'disable',id:entry.id},value ? '插件已启用' : '插件已停用')" />
        </div>
        <p class="line-clamp-2 min-h-10 break-all text-sm leading-5 text-muted-foreground">{{ entry.description }}</p>
        <footer class="mt-auto flex items-center justify-between gap-2">
          <Badge variant="secondary" :class="entry.plugin?.enabled && 'bg-teal-500/10 text-teal-700 dark:text-teal-400'">
            {{ entry.plugin ? !entry.plugin.enabled ? '已停用' : entry.plugin.sessionOnly ? '仅本次登录' : entry.plugin.transport === 'stdio' ? '按需启动' : entry.plugin.tools.length + ' 个工具'
              : entry.auth === 'oauth' ? 'OAuth 授权' : entry.auth === 'dingtalk' ? '专属地址' : entry.auth === 'bearer' ? '访问令牌' : '无需登录' }}
          </Badge>
          <Button v-if="desktop && entry.id === 'dingtalk' && entry.plugin" variant="ghost" size="icon-sm" class="ml-auto"
            title="添加钉钉服务" aria-label="添加钉钉服务" :disabled="!!pending || !state?.allowed" @click="show('dingtalk', undefined, true)"><IconPlus /></Button>
          <Button v-if="desktop" variant="outline" size="sm" :disabled="!!pending || !state?.allowed && !entry.plugin" @click="show(entry.id,entry.plugin)">
            <IconAdjustments v-if="entry.plugin" /><IconPlug v-else />{{ entry.plugin ? '管理' : entry.url ? '连接' : '启用' }}
          </Button>
        </footer>
      </article>
    </div>
    <div v-else class="grid h-44 place-content-center gap-2 rounded-xl border text-center text-sm text-muted-foreground">
      <IconPlug class="mx-auto size-7" />{{ query ? '没有匹配的插件' : filter === '已启用' ? '还没有启用插件' : '还没有添加自定义服务器' }}
      <Button variant="link" @click="query = ''; filter = '全部'">浏览全部插件</Button>
    </div>
    <p v-if="desktop" class="text-xs leading-5 text-muted-foreground">配置仅用于当前账号和设备。新启用的插件从下一次研究任务起生效，停用后立即停止访问。</p>

    <Dialog :open="dialog" @update:open="v => { if (!pending) dialog = v }">
      <DialogContent class="max-h-[88vh] overflow-y-auto sm:max-w-lg" :show-close-button="!pending">
        <DialogHeader>
          <DialogTitle>{{ removing ? '移除插件' : preset?.name ?? (active ? '管理 MCP 服务器' : '添加 MCP 服务器') }}</DialogTitle>
          <DialogDescription>{{ removing ? '会清除本机连接和凭据。第三方账号授权可在服务商处撤销。' : preset?.description ?? '仅添加你信任的服务。插件工具的返回内容将发送给模型。' }}</DialogDescription>
        </DialogHeader>
        <form v-if="!removing" class="grid min-w-0 gap-4" @submit.prevent="save">
          <fieldset class="grid min-w-0 gap-3" :disabled="!!pending">
            <template v-if="!preset">
              <div class="flex items-center gap-3">
                <div class="grid size-12 shrink-0 place-items-center rounded-xl border bg-muted/50">
                  <img v-if="form.icon" :src="form.icon" class="size-9 rounded-md" alt="插件图标" />
                  <IconPlug v-else class="size-6 text-muted-foreground" />
                </div>
                <div class="space-y-1">
                  <input ref="iconInput" type="file" class="hidden" accept="image/png,image/jpeg,image/webp" @change="chooseIcon" />
                  <Button type="button" size="sm" variant="outline" :disabled="iconLoading" @click="iconInput?.click()">{{ form.icon ? '更换图标' : '上传图标' }}</Button>
                  <Button v-if="form.icon" type="button" variant="ghost" size="sm" :disabled="iconLoading" @click="form.icon = ''">移除</Button>
                  <p class="text-xs text-muted-foreground">PNG、JPEG 或 WebP，最大 2 MB</p>
                </div>
              </div>
              <Label for="plugin-name">插件名称</Label>
              <Input id="plugin-name" v-model="form.name" required maxlength="50" placeholder="我的服务" />
              <Label>连接方式</Label>
              <Select v-model="form.transport" :disabled="!!active">
                <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="http">Streamable HTTP</SelectItem><SelectItem value="stdio" :disabled="!state?.stdio">本机进程 · stdio</SelectItem></SelectContent>
              </Select>
            </template>
            <template v-if="form.transport === 'http'">
              <template v-if="!preset">
                <Label for="plugin-url">服务器地址</Label>
                <Input id="plugin-url" v-model="form.url" type="url" placeholder="https://example.org/mcp" required />
                <Label>身份验证</Label>
                <Select v-model="form.auth"><SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="none">无需登录</SelectItem><SelectItem value="bearer">Bearer 令牌</SelectItem><SelectItem value="oauth">OAuth 动态注册</SelectItem></SelectContent>
                </Select>
              </template>
              <p v-if="preset?.hint" class="text-xs text-muted-foreground">{{ preset.hint }}</p>
              <template v-if="form.auth === 'dingtalk'">
                <p class="text-sm leading-6 text-muted-foreground">
                  在 <a class="text-primary underline underline-offset-4" href="https://aihub.dingtalk.com/" target="_blank" rel="noopener noreferrer">钉钉 AI 应用市场</a>
                  选择 MCP 服务，获取 MCP Server 配置并复制 Streamable HTTP 地址。
                </p>
                <Label for="dingtalk-name">服务名称</Label>
                <Input id="dingtalk-name" v-model="dingTalkName" maxlength="40" :required="!form.id" placeholder="例如 文档、日历或待办" />
                <Label for="dingtalk-address">专属连接地址</Label>
                <Input id="dingtalk-address" v-model="form.token" type="password" autocomplete="new-password" required maxlength="4096"
                  :placeholder="active ? '重新连接时请粘贴新地址' : 'https://mcp-gw.dingtalk.com/server/…?key=…'" />
              </template>
              <template v-if="!preset && form.auth === 'bearer'">
                <Label for="plugin-token">访问令牌</Label>
                <Input id="plugin-token" v-model="form.token" type="password" autocomplete="new-password" :required="!active" :placeholder="active ? '留空沿用原地址的令牌' : '仅填写令牌内容'" />
              </template>
              <p v-if="!pending && form.auth === 'oauth'" class="text-sm text-muted-foreground">将在系统浏览器中请求授权。请核对服务商域名和权限后再确认。</p>
            </template>
            <template v-else-if="form.transport === 'stdio'">
              <Label for="plugin-program">可执行文件绝对路径</Label><Input id="plugin-program" v-model="form.command" required placeholder="/usr/bin/node" />
              <Label for="plugin-args">启动参数 · JSON 数组</Label><Textarea id="plugin-args" v-model="args" class="font-mono" />
              <Label for="plugin-env">环境变量 · JSON 对象</Label><Input id="plugin-env" v-model="env" type="password" autocomplete="new-password" placeholder="可选，重新保存时需重新填写" />
              <p class="text-xs text-muted-foreground">参数以明文保存。密钥请放入环境变量。保存时不会执行程序，任务首次启动该进程前会请求批准。</p>
            </template>
            <p v-else class="text-sm text-muted-foreground">插件随客户端提供，生成图表源码时不连接外部服务。</p>
            <p v-if="form.auth !== 'none' || form.transport === 'stdio'" class="flex items-start gap-2 text-xs text-muted-foreground"><IconLock class="size-4 shrink-0" />凭据由系统密钥环加密。密钥环不可用时仅在本次登录期间保留。</p>
            <div v-if="active?.tools.length" class="grid gap-2">
              <Label>可用工具 · {{ active.tools.length }}</Label>
              <div class="flex max-h-32 flex-wrap gap-1 overflow-y-auto" data-i18n-skip>
                <Badge v-for="tool in active.tools" :key="tool" variant="secondary" class="max-w-full break-all whitespace-normal font-mono">{{ tool }}</Badge>
              </div>
            </div>
          </fieldset>
          <DialogFooter class="flex-wrap gap-2">
            <Button v-if="active" type="button" variant="ghost" class="mr-auto text-destructive" :disabled="!!pending" @click="removing = true; error = ''"><IconTrash />移除</Button>
            <Button v-if="active && form.transport === 'http'" type="button" variant="outline" :disabled="!!pending || !state?.allowed" @click="send({type:'test',id:active.id},'连接正常，工具列表已更新')"><IconRefresh />测试已存连接</Button>
            <Button v-if="!pending || !preset" type="submit" :disabled="iconLoading || !!pending || !state?.allowed || form.transport === 'stdio' && !state.stdio">
              <Spinner v-if="pending" />{{ form.transport === 'http' ? form.auth === 'oauth' ? active ? '重新授权' : '授权并连接' : '保存并连接' : '保存并启用' }}
            </Button>
          </DialogFooter>
        </form>
        <DialogFooter v-else>
          <Button variant="outline" :disabled="!!pending" @click="removing = false">取消</Button>
          <Button variant="destructive" :disabled="!!pending" @click="active && send({type:'remove',id:active.id},'插件已移除')">确认移除</Button>
        </DialogFooter>
        <div v-if="pending && form.transport === 'http'" class="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          {{ form.auth === 'oauth' && pending === 'save' ? '正在连接，请在浏览器中完成授权…' : '正在获取插件工具列表…' }}
          <Button size="sm" variant="outline" @click="cancelConnection">取消连接</Button>
        </div>
        <Alert v-if="error" variant="destructive"><AlertDescription>{{ error }}</AlertDescription></Alert>
      </DialogContent>
    </Dialog>
  </section>
</template>
