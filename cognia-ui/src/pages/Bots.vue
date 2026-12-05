<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import {
  IconAlertTriangle,
  IconArrowRight,
  IconLock,
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconLink,
  IconMessageChatbot,
  IconPlus,
  IconRefresh,
  IconRobot,
  IconSettings,
  IconShieldLock,
  IconSparkles,
  IconTrash,
} from '@tabler/icons-vue'
import { toast } from 'vue-sonner'
import { botApi } from '@/api'
import { useUserStore } from '@/stores/user'
import type { Bot, BotChannelOption, BotPlatform, BotUserBinding, SaveBotPayload } from '@/types/api'
import larkLogo from '@/assets/lark.png'
import dingtalkLogo from '@/assets/dingtalk.png'
import qqbotLogo from '@/assets/qqbot.png'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

const DOCS_URL = 'https://github.com/bao-cn/Cognia/blob/dev/docs/BOTS.md'

const userStore = useUserStore()
const canManage = computed(() => userStore.hasPermission('bot:manage'))

interface PlatformField { key: string; label: string; placeholder: string; required?: boolean; hint?: string }
interface PlatformStep { text: string; permissions?: string[]; suffix?: string }
interface PlatformMeta {
  label: string
  icon: string
  description: string
  className: string
  fields: PlatformField[]
  steps: PlatformStep[]
  maintenance?: boolean
}

const platforms: Record<BotPlatform, PlatformMeta> = {
  FEISHU: {
    label: '飞书',
    icon: larkLogo,
    description: '企业自建应用，群内 @ 机器人',
    className: 'bg-sky-500/10 text-sky-500 ring-sky-500/20',
    fields: [
      { key: 'appId', label: 'App ID', placeholder: 'cli_xxxxxxxxxxxx', required: true },
      { key: 'appSecret', label: 'App Secret', placeholder: '应用凭证 App Secret', required: true },
      { key: 'verificationToken', label: 'Verification Token', placeholder: '事件订阅 Verification Token', required: true },
      { key: 'encryptKey', label: 'Encrypt Key（可选）', placeholder: '开启加密推送时填写' },
    ],
    steps: [
      { text: '在飞书开放平台创建「企业自建应用」，在应用能力中启用机器人。' },
      {
        text: '申请',
        permissions: ['im:message', 'im:message.group_at_msg:readonly', 'im:message:send_as_bot'],
        suffix: '权限。',
      },
      { text: '事件订阅选择「接收消息 v2.0」，请求地址填写上方回调地址。' },
      { text: '复制 App ID、App Secret、Verification Token；开启加密时再填 Encrypt Key。' },
    ],
  },
  DINGTALK: {
    label: '钉钉',
    icon: dingtalkLogo,
    description: '回调能力维护中，暂停新建',
    maintenance: true,
    className: 'bg-blue-500/10 text-blue-500 ring-blue-500/20',
    fields: [
      { key: 'appKey', label: 'Client ID（AppKey）', placeholder: '企业内部应用 Client ID', required: true },
      { key: 'appSecret', label: 'Client Secret（AppSecret）', placeholder: '企业内部应用 Client Secret', required: true },
      { key: 'robotCode', label: 'RobotCode（可选）', placeholder: '留空时默认使用 Client ID', hint: '仅当机器人页面显示的编码与 Client ID 不同时填写。' },
      { key: 'token', label: '回调 Token（可选）', placeholder: '事件订阅 Token', hint: '开启加密推送时必须填写。' },
      { key: 'aesKey', label: 'EncodingAESKey（可选）', placeholder: '43 位 EncodingAESKey', hint: '开启加密推送时与 Token 一起填写。' },
    ],
    steps: [
      { text: '在钉钉开放平台创建「企业内部应用」，从凭证与基础信息复制 Client ID 与 Client Secret。' },
      { text: '添加应用能力「机器人」，消息接收模式选择「HTTP 回调」，把上方地址填入消息接收地址。' },
      { text: '在权限管理申请企业内机器人发送消息权限', permissions: ['qyapi_robot_sendmsg'] },
      { text: '若开启事件加密，在「事件订阅」复制 Token 与 EncodingAESKey 填入左侧；发布应用并设置可见范围，然后群内 @ 机器人提问。' },
    ],
  },
  QQ: {
    label: 'QQBot',
    icon: qqbotLogo,
    description: 'QQ 开放平台群机器人',
    className: 'bg-indigo-500/10 text-indigo-400 ring-indigo-500/20',
    fields: [
      { key: 'appId', label: 'AppID', placeholder: 'QQ 机器人 AppID', required: true },
      { key: 'clientSecret', label: 'AppSecret', placeholder: 'QQ 机器人 AppSecret', required: true },
    ],
    steps: [
      { text: '在 QQ 开放平台创建机器人应用，记录 AppID 与 AppSecret。签名密钥由 AppSecret 推导，无需公钥/私钥。' },
      { text: '在「开发设置 → 回调配置」填写上方回调地址，选择「Webhook」模式。' },
      { text: '订阅「群 @ 消息」事件', permissions: ['GROUP_AT_MESSAGE_CREATE'] },
      { text: '将 AppID、AppSecret 填入左侧即可。' },
    ],
  },
}

const loading = ref(true)
const bots = ref<Bot[]>([])
const channels = ref<BotChannelOption[]>([])
const dialogOpen = ref(false)
const platformPickerOpen = ref(false)
const deleteTarget = ref<Bot | null>(null)
const deleting = ref(false)
const saving = ref(false)
const editing = ref<Bot | null>(null)
const bindings = ref<BotUserBinding[]>([])
const bindingSaving = ref(false)
const channelSearch = ref('')
const bindingForm = reactive({ platformUserId: '', username: '' })
const callbackBase = ref('')
const callbackEnvironment = ref('development')
const draftCallbackToken = ref('')

const form = reactive({
  name: '',
  platform: 'FEISHU' as BotPlatform,
  callbackToken: '',
  credentials: {} as Record<string, string>,
  systemPrompt: '',
  channelIds: [] as number[],
  securityMode: false,
  enabled: true,
})

const currentPlatform = computed(() => platforms[form.platform])
const filteredChannels = computed(() => {
  const query = channelSearch.value.trim().toLowerCase()
  if (!query) return channels.value
  return channels.value.filter(channel =>
    channel.name.toLowerCase().includes(query)
    || channel.ownerName?.toLowerCase().includes(query)
    || channel.ownerSlug?.toLowerCase().includes(query))
})
const selectedChannels = computed(() => channels.value.filter(channel => form.channelIds.includes(channel.id)))

async function load() {
  loading.value = true
  try {
    const [list, available, base] = await Promise.all([botApi.list(), botApi.channels(), botApi.callbackBase()])
    bots.value = list
    channels.value = available
    callbackBase.value = base.baseUrl
    callbackEnvironment.value = base.environment
  } catch (err: any) {
    toast.error(err?.message || '加载机器人失败')
  } finally {
    loading.value = false
  }
}
onMounted(load)

function resetForm() {
  form.name = ''
  form.platform = 'FEISHU'
  form.callbackToken = ''
  draftCallbackToken.value = ''
  form.credentials = {}
  form.systemPrompt = ''
  form.channelIds = []
  form.securityMode = false
  form.enabled = true
  channelSearch.value = ''
  bindingForm.platformUserId = ''
  bindingForm.username = ''
  bindings.value = []
}

function newCallbackToken() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID().replaceAll('-', '')
  }
  const bytes = new Uint8Array(18)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

function openCreate() {
  editing.value = null
  resetForm()
  platformPickerOpen.value = true
}

function choosePlatform(platform: BotPlatform) {
  if (platforms[platform].maintenance) {
    toast.error('钉钉机器人正在维护，暂时无法新建')
    return
  }
  resetForm()
  form.platform = platform
  draftCallbackToken.value = newCallbackToken()
  form.callbackToken = draftCallbackToken.value
  platformPickerOpen.value = false
  nextTick(() => {
    dialogOpen.value = true
  })
}

async function openEdit(bot: Bot) {
  editing.value = bot
  resetForm()
  form.name = bot.name
  form.platform = bot.platform
  form.channelIds = bot.channels.map(channel => channel.id)
  form.securityMode = bot.securityMode
  form.enabled = bot.enabled
  form.systemPrompt = bot.systemPrompt ?? ''
  credentialFields.value.forEach(field => { form.credentials[field.key] = '' })
  dialogOpen.value = true
  await loadBindings(bot.id)
}

const credentialFields = computed(() => currentPlatform.value.fields)

const dialogCallbackUrl = computed(() => {
  if (editing.value) return editing.value.callbackUrl
  if (!draftCallbackToken.value) return ''
  const base = callbackBase.value || window.location.origin
  return `${base.replace(/\/+$/, '')}/api/v1/bots/callback/${form.platform.toLowerCase()}/${draftCallbackToken.value}`
})

function toggleChannel(id: number, checked: boolean) {
  if (checked) {
    if (!form.channelIds.includes(id)) form.channelIds.push(id)
  } else {
    form.channelIds = form.channelIds.filter(item => item !== id)
  }
}

function buildPayload(): SaveBotPayload {
  const credentials: Record<string, string> = {}
  for (const field of credentialFields.value) {
    const value = (form.credentials[field.key] || '').trim()
    if (value) credentials[field.key] = value
  }
  return {
    name: form.name.trim(),
    platform: form.platform,
    callbackToken: editing.value ? undefined : form.callbackToken,
    credentials,
    systemPrompt: form.systemPrompt.trim(),
    channelIds: [...form.channelIds],
    securityMode: form.securityMode,
    enabled: form.enabled,
  }
}

async function save() {
  if (!form.name.trim()) { toast.error('请填写机器人名称'); return }
  if (form.channelIds.length === 0) { toast.error('请至少绑定一个频道'); return }
  for (const field of credentialFields.value) {
    if (field.required && !editing.value && !(form.credentials[field.key] || '').trim()) {
      toast.error(`请填写 ${field.label}`)
      return
    }
  }
  saving.value = true
  try {
    if (editing.value) {
      await botApi.update(editing.value.id, buildPayload())
      toast.success('机器人已更新')
    } else {
      await botApi.create(buildPayload())
      toast.success('机器人已创建')
    }
    dialogOpen.value = false
    await load()
  } catch (err: any) {
    toast.error(err?.message || '保存失败')
  } finally {
    saving.value = false
  }
}

async function toggleEnabled(bot: Bot, enabled: boolean) {
  try {
    const updated = await botApi.setEnabled(bot.id, enabled)
    const index = bots.value.findIndex(item => item.id === bot.id)
    if (index >= 0) bots.value[index] = updated
    toast.success(enabled ? '机器人已启用' : '机器人已停用')
  } catch (err: any) {
    toast.error(err?.message || '操作失败')
  }
}

async function remove() {
  if (!deleteTarget.value) return
  deleting.value = true
  try {
    await botApi.remove(deleteTarget.value.id)
    bots.value = bots.value.filter(item => item.id !== deleteTarget.value!.id)
    toast.success('机器人已删除')
    deleteTarget.value = null
  } catch (err: any) {
    toast.error(err?.message || '删除失败')
  } finally {
    deleting.value = false
  }
}

async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast.success('已复制')
  } catch {
    toast.error('复制失败，请手动选择')
  }
}

function channelLabel(channel: BotChannelOption) {
  return `${channel.name} · @${channel.ownerSlug}`
}

async function loadBindings(botId: string) {
  try {
    bindings.value = await botApi.bindings(botId)
  } catch {
    bindings.value = []
  }
}

async function addBinding() {
  if (!editing.value) return
  if (!bindingForm.platformUserId.trim() || !bindingForm.username.trim()) {
    toast.error('请填写群成员 ID 和系统用户名')
    return
  }
  bindingSaving.value = true
  try {
    const binding = await botApi.addBinding(editing.value.id, bindingForm.platformUserId.trim(), bindingForm.username.trim())
    bindings.value.unshift(binding)
    bindingForm.platformUserId = ''
    bindingForm.username = ''
    toast.success('已绑定系统账号')
  } catch (err: any) {
    toast.error(err?.message || '绑定失败')
  } finally {
    bindingSaving.value = false
  }
}

async function removeBinding(binding: BotUserBinding) {
  if (!editing.value) return
  try {
    await botApi.removeBinding(editing.value.id, binding.id)
    bindings.value = bindings.value.filter(item => item.id !== binding.id)
    toast.success('已解除绑定')
  } catch (err: any) {
    toast.error(err?.message || '解除绑定失败')
  }
}

</script>

<template>
  <div class="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 md:p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex flex-col gap-1">
        <h1 class="flex items-center gap-2 text-xl font-semibold">
          <IconRobot class="size-5 text-muted-foreground" />
          机器人
        </h1>
        <p class="text-sm text-muted-foreground">把 Cognia 频道接入飞书、钉钉或 QQ 群，群内提问只会在绑定频道里检索。</p>
      </div>
      <div class="flex items-center gap-2">
        <Button variant="outline" size="sm" :disabled="loading" @click="load">
          <IconRefresh class="mr-1 size-4" />刷新
        </Button>
        <Button v-if="canManage" size="sm" @click="openCreate">
          <IconPlus class="mr-1 size-4" />新建机器人
        </Button>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
      <IconShieldLock class="size-4 shrink-0 text-emerald-500" />
      <span>Webhook 回调模式。检索范围由绑定频道强制限定；安全模式还会校验群成员绑定的 Cognia 账号及其频道权限。</span>
      <a :href="DOCS_URL" target="_blank" rel="noreferrer" class="inline-flex items-center gap-1 text-foreground hover:underline">
        接入文档<IconExternalLink class="size-3" />
      </a>
    </div>

    <div v-if="loading" class="flex h-64 items-center justify-center rounded-xl border">
      <Spinner class="size-6" />
    </div>

    <section v-else-if="bots.length === 0" class="flex flex-col items-center gap-3 rounded-xl border px-6 py-16 text-center">
      <div class="flex size-12 items-center justify-center rounded-full bg-muted">
        <IconRobot class="size-6 text-muted-foreground" />
      </div>
      <div class="flex flex-col gap-1">
        <p class="text-sm font-medium">还没有机器人</p>
        <p class="text-xs text-muted-foreground">创建一个机器人，把频道知识接入你的群聊。</p>
      </div>
      <Button v-if="canManage" size="sm" @click="openCreate"><IconPlus class="mr-1 size-4" />新建机器人</Button>
    </section>

    <section v-else class="grid gap-4 md:grid-cols-2">
      <article v-for="bot in bots" :key="bot.id" class="flex flex-col rounded-xl border bg-card">
        <header class="flex items-start gap-3 border-b px-4 py-3">
          <div class="flex size-10 shrink-0 items-center justify-center rounded-lg text-sm font-semibold ring-1 ring-inset"
            :class="platforms[bot.platform].className">
            <img :src="platforms[bot.platform].icon" alt="" class="object-contain" />
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="truncate text-sm font-semibold">{{ bot.name }}</h2>
              <Badge variant="secondary" class="text-[10px]">{{ platforms[bot.platform].label }}</Badge>
              <Badge v-if="bot.securityMode" variant="outline" class="gap-1 text-[10px] text-emerald-600 border-emerald-500/30">
                <IconShieldLock class="size-3" />安全模式
              </Badge>
              <Badge v-else variant="outline" class="text-[10px]">简易模式</Badge>
            </div>
            <p class="mt-1 truncate text-xs text-muted-foreground">
              已绑定 {{ bot.channels.length }} 个频道
            </p>
          </div>
          <div class="flex items-center gap-2">
            <Switch :model-value="bot.enabled" :disabled="!canManage" @update:model-value="toggleEnabled(bot, !!$event)" />
          </div>
        </header>

        <div class="flex flex-1 flex-col gap-3 px-4 py-3">
          <div class="flex flex-wrap gap-1.5">
            <span v-for="channel in bot.channels.slice(0, 3)" :key="channel.id"
              class="rounded-md bg-muted px-2 py-1 text-[11px] text-muted-foreground">
              {{ channel.name }}
            </span>
            <span v-if="bot.channels.length > 3" class="rounded-md bg-muted px-2 py-1 text-[11px] text-muted-foreground">
              +{{ bot.channels.length - 3 }}
            </span>
            <span v-if="bot.channels.length === 0" class="text-[11px] text-muted-foreground">还没有绑定频道</span>
          </div>

          <div class="mt-auto flex items-center justify-between gap-2 border-t pt-3">
            <div class="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
              <span class="size-1.5 rounded-full" :class="bot.enabled ? 'bg-emerald-500' : 'bg-muted-foreground/40'" />
              {{ bot.enabled ? '运行中' : '已停用' }}
            </div>
            <div class="flex items-center gap-1">
              <Button v-if="canManage" variant="ghost" size="sm" class="h-7 text-xs" @click="openEdit(bot)">
                <IconSettings class="mr-1 size-3.5" />编辑
              </Button>
              <Button v-if="canManage" variant="ghost" size="sm" class="h-7 text-xs text-muted-foreground hover:text-destructive" @click="deleteTarget = bot">
                <IconTrash class="mr-1 size-3.5" />删除
              </Button>
            </div>
          </div>
        </div>
      </article>
    </section>

    <!-- Platform picker -->
    <Dialog v-model:open="platformPickerOpen">
      <DialogContent class="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>选择机器人平台</DialogTitle>
          <DialogDescription>先选择接入平台，再填写该平台的应用凭证。</DialogDescription>
        </DialogHeader>
        <div class="grid gap-3 sm:grid-cols-2">
          <button v-for="(meta, key) in platforms" :key="key" type="button" :disabled="meta.maintenance"
            class="group flex items-center gap-3 rounded-xl border bg-card p-4 text-left transition"
            :class="meta.maintenance
              ? 'cursor-not-allowed opacity-75'
              : 'hover:border-foreground/25 hover:bg-muted/30'"
            @click="choosePlatform(key as BotPlatform)">
            <span class="flex size-11 shrink-0 items-center justify-center rounded-lg border bg-background">
              <img :src="meta.icon" alt="" class="object-contain" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-2 text-sm font-medium">
                {{ meta.label }}
                <Badge v-if="meta.maintenance" variant="secondary" class="h-5 px-1.5 text-[10px]">维护中</Badge>
              </span>
              <span class="mt-0.5 block text-[11px] text-muted-foreground">{{ meta.description }}</span>
            </span>
            <IconArrowRight v-if="!meta.maintenance" class="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" />
            <IconLock v-else class="size-4 shrink-0 text-muted-foreground" />
          </button>
          <div class="flex items-center gap-3 rounded-xl border border-dashed p-4 opacity-60">
            <span class="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted/40">
              <IconSparkles class="size-5 text-muted-foreground" />
            </span>
            <div class="min-w-0">
              <p class="text-sm font-medium">敬请期待</p>
              <p class="mt-0.5 text-[11px] text-muted-foreground">微信群、Slack 等平台正在接入</p>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>

    <!-- Create / edit -->
    <Dialog v-model:open="dialogOpen">
      <DialogContent class="sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle class="flex items-center gap-2.5">
            <img :src="currentPlatform.icon" alt="" class="size-7 rounded-md object-contain" />
            {{ editing ? '编辑机器人' : `新建${currentPlatform.label}机器人` }}
            <Badge variant="secondary">{{ currentPlatform.label }}</Badge>
          </DialogTitle>
          <DialogDescription>
            {{ editing ? '修改凭证、绑定频道和安全策略。凭证留空表示保持原值。' : '填写平台凭证并绑定频道。群内提问只会检索这些频道。' }}
          </DialogDescription>
        </DialogHeader>

        <div class="grid gap-4">
          <div class="flex items-center gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] px-4 py-3">
            <IconLink class="size-4 shrink-0 text-emerald-500" />
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <h3 class="text-sm font-semibold">回调地址</h3>
                <Badge variant="outline" class="border-emerald-500/30 text-[10px] text-emerald-500">WEBHOOK</Badge>
                <Badge v-if="callbackEnvironment === 'development'" variant="secondary" class="text-[10px]">
                  开发环境 · 内网穿透
                </Badge>
              </div>
              <code class="mt-1 block truncate text-[11px] text-muted-foreground">{{ dialogCallbackUrl }}</code>
            </div>
            <Button variant="outline" size="sm" class="shrink-0" :disabled="!dialogCallbackUrl" @click="copy(dialogCallbackUrl)">
              <IconCopy class="mr-1 size-3.5" />复制
            </Button>
          </div>

          <div class="grid gap-4 md:grid-cols-[1.05fr_1fr_0.95fr]">
            <div class="flex min-w-0 flex-col gap-4">
              <div class="grid gap-2">
                <Label for="bot-name">机器人名称</Label>
                <Input id="bot-name" v-model="form.name" maxlength="64" placeholder="例如：产品知识助手" />
              </div>

              <div class="rounded-xl border bg-muted/20">
                <div class="flex items-center justify-between border-b px-3 py-2.5">
                  <div class="flex items-center gap-2">
                    <IconSettings class="size-4 text-muted-foreground" />
                    <h3 class="text-sm font-semibold">{{ currentPlatform.label }}接入配置</h3>
                  </div>
                  <a :href="DOCS_URL" target="_blank" rel="noreferrer" class="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
                    文档<IconExternalLink class="size-3" />
                  </a>
                </div>
                <div class="grid gap-3 p-3 sm:grid-cols-2">
                  <div v-for="field in credentialFields" :key="field.key" class="grid min-w-0 gap-1.5">
                    <Label :for="`bot-${field.key}`" class="text-xs">{{ field.label }}</Label>
                    <Input :id="`bot-${field.key}`" v-model="form.credentials[field.key]" type="password"
                      class="h-8 text-xs" autocomplete="new-password" :placeholder="field.placeholder" />
                    <p v-if="field.hint" class="text-[10px] text-muted-foreground">{{ field.hint }}</p>
                    <p v-else-if="editing" class="text-[10px] text-muted-foreground">留空保持已有值</p>
                  </div>
                </div>
              </div>

              <div class="rounded-xl border bg-muted/20">
                <div class="flex items-center justify-between border-b px-3 py-2.5">
                  <div class="flex items-center gap-2">
                    <IconMessageChatbot class="size-4 text-muted-foreground" />
                    <h3 class="text-sm font-semibold">系统提示词</h3>
                  </div>
                  <Badge variant="secondary">可选</Badge>
                </div>
                <div class="p-3">
                  <Textarea v-model="form.systemPrompt" :rows="5" maxlength="8000"
                    class="text-xs leading-5"
                    placeholder="留空使用「Prompt 配置 → 群机器人默认提示词」" />
                  <p class="mt-2 text-[10px] text-muted-foreground">
                    该提示词只对当前机器人实例生效，优先级高于后台默认提示词；检索范围仍受绑定频道强制限制。
                  </p>
                </div>
              </div>
            </div>

            <div class="flex min-w-0 flex-col rounded-xl border">
              <div class="flex items-start justify-between gap-2 border-b px-3 py-2.5">
                <div>
                  <h3 class="text-sm font-semibold">绑定频道</h3>
                  <p class="mt-0.5 text-[10px] text-muted-foreground">检索范围硬限制在这些频道内</p>
                </div>
                <Badge variant="secondary">已选 {{ form.channelIds.length }}</Badge>
              </div>
              <div class="border-b p-2.5">
                <Input v-model="channelSearch" placeholder="搜索频道名称或所有者" class="h-8 text-xs" />
              </div>
              <div class="min-h-0 flex-1 overflow-y-auto p-1.5" style="max-height: 18rem">
                <div v-if="filteredChannels.length === 0" class="px-2 py-8 text-center text-xs text-muted-foreground">没有可用频道</div>
                <label v-for="channel in filteredChannels" :key="channel.id"
                  class="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-2 hover:bg-muted/50">
                  <Checkbox class="mt-0.5" :model-value="form.channelIds.includes(channel.id)"
                    @update:model-value="toggleChannel(channel.id, !!$event)" />
                  <span class="min-w-0 flex-1">
                    <span class="flex items-center gap-1.5">
                      <span class="truncate text-xs font-medium">{{ channel.name }}</span>
                      <Badge v-if="channel.subscribed" variant="outline" class="shrink-0 text-[9px]">已订阅</Badge>
                      <Badge v-else-if="channel.isPublic" variant="outline" class="shrink-0 text-[9px]">公开</Badge>
                      <Badge v-else variant="outline" class="shrink-0 text-[9px]">私有</Badge>
                    </span>
                    <span class="mt-0.5 block truncate text-[10px] text-muted-foreground">{{ channelLabel(channel) }}</span>
                  </span>
                </label>
              </div>
              <div v-if="selectedChannels.length" class="flex flex-wrap gap-1 border-t p-2.5">
                <Badge v-for="channel in selectedChannels" :key="channel.id" variant="secondary" class="gap-1 text-[10px]">
                  <IconCheck class="size-3" />{{ channel.name }}
                </Badge>
              </div>
            </div>

            <div class="flex min-w-0 flex-col gap-4">
              <div class="rounded-xl border">
                <div class="flex items-start justify-between gap-3 px-3 py-2.5">
                  <div class="flex items-center gap-2">
                    <IconShieldLock class="size-4 text-muted-foreground" />
                    <h3 class="text-sm font-semibold">安全模式</h3>
                  </div>
                  <Switch v-model="form.securityMode" />
                </div>
                <p class="border-t px-3 py-2.5 text-[10px] leading-relaxed text-muted-foreground">
                  默认关闭。开启后，群成员必须绑定 Cognia 账号，且该账号仍需拥有绑定频道的访问权限。
                </p>

                <div v-if="editing" class="border-t px-3 py-2.5">
                  <div class="mb-2 flex items-center justify-between">
                    <p class="text-xs font-medium">已绑定账号</p>
                    <Badge variant="secondary">{{ bindings.length }}</Badge>
                  </div>
                  <div v-if="bindings.length === 0" class="rounded-lg bg-muted/30 px-2.5 py-2 text-[10px] text-muted-foreground">
                    暂无绑定。安全模式下未绑定的群成员无法提问。
                  </div>
                  <div v-else class="flex max-h-28 flex-col gap-1 overflow-y-auto">
                    <div v-for="binding in bindings" :key="binding.id" class="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 hover:bg-muted/40">
                      <div class="min-w-0">
                        <p class="truncate text-[11px] font-medium">{{ binding.nickname || binding.username }} <span class="text-muted-foreground">@{{ binding.username }}</span></p>
                        <p class="truncate text-[10px] text-muted-foreground">ID：{{ binding.platformUserId }}</p>
                      </div>
                      <Button variant="ghost" size="sm" class="h-6 px-1.5 text-[10px]" @click="removeBinding(binding)">解除</Button>
                    </div>
                  </div>
                  <div class="mt-2 grid gap-1.5">
                    <Input v-model="bindingForm.platformUserId" placeholder="平台群成员 ID" class="h-7 text-[11px]" />
                    <Input v-model="bindingForm.username" placeholder="Cognia 用户名" class="h-7 text-[11px]" />
                    <Button size="sm" variant="outline" class="h-7 text-[11px]" :disabled="bindingSaving" @click="addBinding">
                      <Spinner v-if="bindingSaving" class="mr-1 size-3" />绑定账号
                    </Button>
                  </div>
                </div>
                <p v-else class="border-t px-3 py-2.5 text-[10px] text-muted-foreground">
                  保存机器人后，可在编辑页添加群成员与 Cognia 账号的绑定。
                </p>
              </div>

              <div class="rounded-xl border">
                <div class="flex items-center justify-between border-b px-3 py-2.5">
                  <h3 class="text-sm font-semibold">配置步骤</h3>
                  <a :href="DOCS_URL" target="_blank" rel="noreferrer" class="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
                    完整文档<IconExternalLink class="size-3" />
                  </a>
                </div>
                <ol class="flex flex-col gap-1.5 px-3 py-2.5 text-[11px] text-muted-foreground">
                  <li v-for="(step, index) in currentPlatform.steps" :key="index" class="grid grid-cols-[14px_minmax(0,1fr)] gap-x-1.5">
                    <span class="font-medium text-foreground/50">{{ index + 1 }}.</span>
                    <div class="flex flex-wrap items-center gap-1">
                      <span>{{ step.text }}</span>
                      <button v-for="permission in step.permissions || []" :key="permission" type="button"
                        class="inline-flex items-center gap-1 rounded-md border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground/80 transition hover:border-foreground/30 hover:text-foreground"
                        @click="copy(permission)">
                        {{ permission }}<IconCopy class="size-2.5" />
                      </button>
                      <span v-if="step.suffix">{{ step.suffix }}</span>
                    </div>
                  </li>
                </ol>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter class="gap-2">
          <Button variant="outline" @click="dialogOpen = false">取消</Button>
          <Button :disabled="saving" @click="save">
            <Spinner v-if="saving" class="mr-2 size-4" />{{ editing ? '保存修改' : '创建机器人' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Delete -->
    <Dialog :open="!!deleteTarget" @update:open="value => { if (!value) deleteTarget = null }">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle class="flex items-center gap-2"><IconAlertTriangle class="size-5 text-destructive" />删除机器人</DialogTitle>
          <DialogDescription>
            删除「{{ deleteTarget?.name }}」后，回调地址立即失效，已绑定的频道和账号关系会一并移除。
          </DialogDescription>
        </DialogHeader>
        <DialogFooter class="gap-2">
          <Button variant="outline" @click="deleteTarget = null">取消</Button>
          <Button variant="destructive" :disabled="deleting" @click="remove">
            <Spinner v-if="deleting" class="mr-2 size-4" />删除
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
