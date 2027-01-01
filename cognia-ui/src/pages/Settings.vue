<template>
  <div class="flex flex-col items-center justify-center gap-6 p-6 md:p-10">
    <section class="flex w-full max-w-lg flex-col gap-2">
      <h3 class="text-lg font-bold">{{ $t('settings.account.title') }}</h3>
      <SettingRow link label="个人主页" :description="'@' + userStore.profile?.username" @click="router.push('/' + userStore.profile?.username)" />
      <SettingRow :label="$t('settings.account.phone')" :description="userStore.profile?.phone || '未绑定'">
        <Button variant="outline" size="sm" @click="toast.info('手机号绑定功能暂未开放')">绑定</Button>
      </SettingRow>
      <SettingRow v-for="account in oauthAccounts" :key="account.code" :label="account.name"
        :description="account.linked ? '已关联' : account.enabled ? '未关联' : '未启用'">
        <Button variant="outline" size="sm" :disabled="Boolean(oauthBusy) || (!account.linked && !account.enabled)"
          @click="account.linked ? askUnlink(account) : startOAuthBind(account)">
          <Spinner v-if="oauthBusy === account.code" />
          <component :is="oauthIcon(account.code)" v-else class="size-4" />
          {{ account.linked ? '解绑' : '绑定' }}
        </Button>
      </SettingRow>
      <SettingRow :label="$t('settings.account.email')" :description="userStore.profile?.email || '未绑定'">
        <Button variant="outline" size="sm" @click="openSecurity('email')">{{ $t('settings.other.change') }}</Button>
      </SettingRow>
      <SettingRow :label="$t('settings.account.password')" :description="userStore.profile?.hasPassword ? '已设置登录密码' : '尚未设置登录密码'">
        <Button variant="outline" size="sm" @click="openSecurity('password')">{{ userStore.profile?.hasPassword ? '修改密码' : '设置密码' }}</Button>
      </SettingRow>
      <SettingRow :label="$t('settings.account.2fa')" :description="userStore.profile?.twoFactorEnabled ? '已启用额外的登录验证' : '登录时增加一道验证，保护账号安全。'">
        <Button variant="outline" size="sm" @click="handleTwoFactor">{{ userStore.profile?.twoFactorEnabled ? '管理' : '开启' }}</Button>
      </SettingRow>
      <SettingRow link label="MCP 客户端授权" description="查看服务器地址，管理外部应用的访问权限。" @click="grantsOpen = true" />
      <SettingRow link label="登录设备管理" description="查看最近活动，退出其他设备上的登录。" @click="devicesOpen = true" />
      <SettingRow link danger label="注销账户" description="永久删除此账户，请谨慎操作。" @click="openSecurity('delete')" />
    </section>
    <section class="flex w-full max-w-lg flex-col gap-2">
      <h3 class="text-lg font-bold">{{ $t('settings.teams.title') }}</h3>
      <SettingRow link label="我的团队" description="管理已加入的团队，处理团队邀请。" @click="handleMyTeams" />
      <SettingRow link :label="$t('settings.teams.create')" description="与成员共享频道和技能。" @click="handleCreateTeam" />
    </section>
    <section v-if="supportsAgent" class="flex w-full max-w-lg flex-col gap-2">
      <h3 class="text-lg font-bold">Agent</h3>
      <SettingRow v-if="mobile && userStore.hasPermission('chat:use')" link label="手机控制"
        :description="mobile.current?.phase === 'active' ? '手机已连接，点击管理授权。' : '扫码连接电脑，跟踪和下发所有工作空间的任务。'" @click="mobile.open = true" />
      <SettingRow label="默认权限" description="应用于此设备上的新对话，可在研究模式中单独调整。">
        <AgentPermissionMenu defaults />
      </SettingRow>
      <SettingRow label="任务完成提醒" description="窗口未聚焦时显示对话标题和工作空间并播放提示音，点击通知查看结果。">
        <Switch v-model="completionAlerts" aria-label="任务完成提醒" />
      </SettingRow>
      <SettingRow label="授权提醒" description="需要批准操作时发送系统通知并播放提示音，点击通知返回对话。">
        <Switch v-model="approvalAlerts" aria-label="授权提醒" />
      </SettingRow>
    </section>
    <MemorySettings v-if="userStore.hasPermission('chat:use')" :key="String(userStore.profile?.id)" />
    <section class="flex w-full max-w-lg flex-col gap-2">
      <h3 class="text-lg font-bold">{{ $t('settings.preferences.title') }}</h3>
      <SettingRow :label="$t('settings.preferences.theme')" description="选择浅色、深色或跟随系统。">
        <PreferenceMenu :label="$t('settings.preferences.theme')" :model-value="configStore.configInfo.theme"
          :options="[
            { value: THEMES.SYSTEM, label: $t('settings.preferences.theme.system') },
            { value: THEMES.LIGHT, label: $t('settings.preferences.theme.light') },
            { value: THEMES.DARK, label: $t('settings.preferences.theme.dark') },
          ]" @update:model-value="configStore.setTheme" />
      </SettingRow>
      <SettingRow :label="$t('settings.preferences.language')" description="设置应用界面使用的语言。">
        <PreferenceMenu :label="$t('settings.preferences.language')" :model-value="configStore.configInfo.language"
          :options="languages" @update:model-value="configStore.setLanguage" />
      </SettingRow>
      <SettingRow :label="$t('settings.preferences.auto_websearch')" description="根据提问自动搜索网页，补充最新信息。">
        <Switch :model-value="autoWebSearch" :aria-label="$t('settings.preferences.auto_websearch')" :disabled="savingPreference" @update:model-value="changeAutoWebSearch" />
      </SettingRow>
    </section>
    <section class="flex w-full max-w-lg flex-col gap-2">
      <h3 class="text-lg font-bold">{{ $t('settings.models.title') }}</h3>
      <SettingRow link :label="$t('settings.models.list')" description="查看可用模型和模型信息。" @click="handleModelList" />
    </section>
    <section class="flex w-full max-w-lg flex-col gap-2">
      <h3 class="text-lg font-bold">{{ $t('settings.help_feedback.title') }}</h3>
      <SettingRow link :label="$t('settings.help_feedback.help')" description="查看使用说明和常见问题。" @click="handleHelp" />
      <SettingRow link :label="$t('settings.help_feedback.feedback')" description="提交使用中遇到的问题和建议。" @click="handleFeedback" />
    </section>
    <section class="flex w-full max-w-lg flex-col gap-2">
      <h3 class="text-lg font-bold">{{ $t('settings.about.title') }}</h3>
      <SettingRow link :label="$t('settings.about.service')" description="了解服务条款与使用规则。" @click="handleAgreement" />
      <SettingRow link :label="$t('settings.about.privacy')" description="了解个人信息的处理方式。" @click="handlePrivacy" />
      <SettingRow link :label="$t('settings.about.opensource')" description="查看开源组件及其许可协议。" @click="handleLicense" />
    </section>
    <!-- 退出登录 -->
    <div class="flex w-full max-w-lg pt-2">
      <Button variant="outline" class="w-full h-11 border-red-200 text-red-600 hover:bg-red-50" @click="handleLogout">
        <IconLogout class="mr-2 size-5" />
        退出登录
      </Button>
    </div>

    <Dialog v-model:open="editorOpen">
      <DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>修改头像</DialogTitle>
          <DialogDescription>选择一个新头像，保存后立即生效。手机号需通过短信验证码绑定，暂不支持在此修改。</DialogDescription>
        </DialogHeader>

        <section>
          <div class="flex items-center justify-between">
            <Label>选择头像</Label>
            <Button variant="ghost" size="sm" class="rounded-full text-indigo-600 dark:text-indigo-300" @click="randomAvatar">
              <IconArrowsShuffle class="mr-1.5 size-4" />
              随机一个
            </Button>
          </div>
          <div class="mt-3 flex flex-wrap items-center gap-2">
            <input
              ref="avatarFileInput"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              class="hidden"
              @change="handleAvatarFile"
            />
            <Button
              variant="outline"
              size="sm"
              class="rounded-full"
              :disabled="avatarUploading"
              @click="avatarFileInput?.click()"
            >
              <Spinner v-if="avatarUploading" class="mr-1.5 size-4" />
              <IconUpload v-else class="mr-1.5 size-4" />
              上传自定义头像
            </Button>
            <p class="text-xs text-muted-foreground">支持 JPG / PNG / WebP，自动压缩为 512 × 512 WebP。</p>
          </div>
          <div class="mt-3 grid grid-cols-5 gap-2.5 sm:grid-cols-6">
            <button
              v-for="option in avatarOptions"
              :key="option.file"
              type="button"
              class="group relative aspect-square rounded-2xl border-2 p-1 transition duration-200 hover:scale-105"
              :class="draft.avatar === avatarPath(option.file)
                ? 'border-indigo-500 bg-indigo-50 shadow-md dark:border-indigo-300 dark:bg-indigo-950/40'
                : 'border-transparent bg-muted/50 hover:border-border'"
              :aria-label="option.label"
              :aria-pressed="draft.avatar === avatarPath(option.file)"
              @click="chooseAvatar(option.file)"
            >
              <img :src="resourceUrl(avatarThumbPath(option.file))" :alt="option.label" loading="lazy" decoding="async" class="h-full w-full rounded-xl object-cover" />
              <span
                v-if="draft.avatar === avatarPath(option.file)"
                class="absolute -right-1.5 -top-1.5 inline-flex size-5 items-center justify-center rounded-full bg-indigo-500 text-white shadow ring-2 ring-background"
              >
                <IconCheck class="size-3" />
              </span>
            </button>
          </div>
        </section>

        <div class="mt-4 flex items-center gap-3 rounded-2xl border bg-muted/40 p-3">
          <Avatar class="size-12 ring-2 ring-background">
            <AvatarImage :src="draftPreview" :alt="displayName" class="object-cover" />
            <AvatarFallback>{{ initials }}</AvatarFallback>
          </Avatar>
          <div>
            <p class="text-sm font-medium">{{ displayName }}</p>
            <p class="text-xs text-muted-foreground">选择后点击保存头像即可生效</p>
          </div>
        </div>

        <p v-if="editorError" class="mt-3 rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">{{ editorError }}</p>

        <DialogFooter>
          <Button variant="outline" class="rounded-full" :disabled="saving" @click="editorOpen = false">取消</Button>
          <Button class="rounded-full" :disabled="saving" @click="saveAvatar">
            <Spinner v-if="saving" class="mr-2" />
            保存头像
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog v-model:open="nicknameEditorOpen">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>修改昵称</DialogTitle>
          <DialogDescription>昵称会显示在侧边栏和对话中。手机号需通过短信验证码绑定，不在此处修改。</DialogDescription>
        </DialogHeader>

        <div class="grid gap-2">
          <Label for="settings-nickname">昵称</Label>
          <Input
            id="settings-nickname"
            v-model="nicknameDraft"
            maxlength="32"
            placeholder="给自己起个名字"
            @keyup.enter="saveNickname"
          />
          <p class="text-xs text-muted-foreground">{{ nicknameDraft.length }}/32</p>
        </div>

        <p v-if="nicknameError" class="rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">{{ nicknameError }}</p>

        <DialogFooter>
          <Button variant="outline" class="rounded-full" :disabled="nicknameSaving" @click="nicknameEditorOpen = false">取消</Button>
          <Button class="rounded-full" :disabled="nicknameSaving" @click="saveNickname">
            <Spinner v-if="nicknameSaving" class="mr-2" />
            保存昵称
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <McpGrants v-model:open="grantsOpen" />
    <LoginDevices v-model:open="devicesOpen" />
    <AccountSecurityDialog v-model:open="securityOpen" :mode="securityMode" @updated="onProfileUpdated" />
  </div>

    <Dialog v-model:open="oauthUnlinkOpen">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>解绑账号</DialogTitle>
          <DialogDescription>
            解绑后，将无法使用 {{ oauthUnlinkTarget?.name }} 登录此账户。确定解绑吗？
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" :disabled="Boolean(oauthBusy)" @click="oauthUnlinkOpen = false">取消</Button>
          <Button variant="destructive" :disabled="Boolean(oauthBusy)" @click="confirmUnlink">
            <Spinner v-if="oauthBusy" class="mr-2 size-4" />
            解绑
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
</template>

<script setup lang="ts">
import { resourceUrl } from '@/lib/api-base'
import { computed, onMounted, reactive, ref } from 'vue'
import SettingRow from '@/components/SettingRow.vue'
import Switch from '@/components/ui/switch/Switch.vue'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Spinner } from '@/components/ui/spinner'
import PreferenceMenu from '@/components/PreferenceMenu.vue'
import {
  IconLogout, IconArrowsShuffle, IconCheck, IconUpload,
} from "@tabler/icons-vue"
import McpGrants from '@/components/McpGrants.vue'
import LoginDevices from '@/components/LoginDevices.vue'
import AccountSecurityDialog from '@/components/AccountSecurityDialog.vue'
import { useConfigStore, THEMES, type LocaleType } from '@/stores/config'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { useUserStore } from '@/stores/user'
import { useSiteStore } from '@/stores/site'
import { AVATAR_OPTIONS, avatarPath, avatarThumbnailFromUrl, avatarThumbPath } from '@/lib/avatars'
import { userApi } from '@/api'
import { useMobile, mobileBridge } from '@/stores/mobile'
import { approvalAlerts, completionAlerts, supportsAgent } from '@/api/desktop-agent'
import MemorySettings from '@/components/MemorySettings.vue'
import AgentPermissionMenu from '@/components/AgentPermissionMenu.vue'
import { oauthIcon } from '@/lib/oauth-icons'
import { oauthApi, type UserOAuthAccount } from '@/api/oauth'

const router = useRouter()
const userStore = useUserStore()
const mobile = mobileBridge ? useMobile() : undefined
const siteStore = useSiteStore()
const configStore = useConfigStore()

const displayName = computed(() => userStore.displayName)
const avatar = computed(() => userStore.avatar)
const initials = computed(() => displayName.value.slice(0, 2).toUpperCase())
const avatarOptions = AVATAR_OPTIONS

const editorOpen = ref(false)
const saving = ref(false)
const editorError = ref('')
const draft = reactive({ avatar: '' })
const avatarFileInput = ref<HTMLInputElement | null>(null)
const avatarUploading = ref(false)

function chooseAvatar(file: string): void {
  draft.avatar = avatarPath(file)
  editorError.value = ''
}

function randomAvatar(): void {
  const current = draft.avatar
  const alternatives = avatarOptions.filter(option => avatarPath(option.file) !== current)
  const next = alternatives[Math.floor(Math.random() * alternatives.length)]
  if (next) chooseAvatar(next.file)
}

const draftPreview = computed(() => avatarThumbnailFromUrl(draft.avatar || avatar.value))

async function toSquareWebp(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  try {
    const side = Math.min(bitmap.width, bitmap.height)
    const size = Math.min(512, side)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext('2d')
    if (!context) throw new Error('当前浏览器不支持图片处理')
    context.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size,
    )
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9))
    if (!blob) throw new Error('头像转换失败，请更换图片重试')
    return blob
  } finally {
    bitmap.close()
  }
}

async function handleAvatarFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!file.type.startsWith('image/')) {
    editorError.value = '请选择图片文件'
    return
  }
  avatarUploading.value = true
  editorError.value = ''
  try {
    const blob = await toSquareWebp(file)
    const updated = await userApi.uploadAvatar(blob)
    userStore.setProfile(updated)
    draft.avatar = updated.avatar || ''
    toast.success('头像已上传')
  } catch (error) {
    editorError.value = error instanceof Error ? error.message : '头像上传失败'
  } finally {
    avatarUploading.value = false
  }
}

async function saveAvatar(): Promise<void> {
  saving.value = true
  editorError.value = ''
  try {
    const updated = await userApi.updateMe({ avatar: draft.avatar || undefined })
    userStore.setProfile(updated)
    editorOpen.value = false
    toast.success('头像已更新')
  } catch (error) {
    editorError.value = error instanceof Error ? error.message : '头像保存失败'
  } finally {
    saving.value = false
  }
}

const nicknameEditorOpen = ref(false)
const nicknameSaving = ref(false)
const nicknameError = ref('')
const nicknameDraft = ref('')

async function saveNickname(): Promise<void> {
  const nickname = nicknameDraft.value.trim()
  if (!nickname) {
    nicknameError.value = '昵称不能为空'
    return
  }
  nicknameSaving.value = true
  nicknameError.value = ''
  try {
    const updated = await userApi.updateMe({ nickname })
    userStore.setProfile(updated)
    nicknameEditorOpen.value = false
    toast.success('昵称已更新')
  } catch (error) {
    nicknameError.value = error instanceof Error ? error.message : '昵称保存失败'
  } finally {
    nicknameSaving.value = false
  }
}

const securityOpen = ref(false)
const devicesOpen = ref(false)
const grantsOpen = ref(false)
const securityMode = ref<'password' | 'twofa' | 'email' | 'delete' | 'models'>('password')
const oauthAccounts = ref<UserOAuthAccount[]>([])
const oauthLoading = ref(false)
const oauthBusy = ref('')
const oauthUnlinkOpen = ref(false)
const oauthUnlinkTarget = ref<UserOAuthAccount | null>(null)
async function loadOAuthAccounts() {
  oauthLoading.value = true
  try {
    oauthAccounts.value = await oauthApi.userAccounts()
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '加载第三方账号失败')
  } finally {
    oauthLoading.value = false
  }
}
async function startOAuthBind(account: UserOAuthAccount) {
  if (!account.enabled || oauthBusy.value) return
  oauthBusy.value = account.code
  try {
    const redirectUri = `${window.location.origin}/oauth/callback?provider=${account.code}`
    const url = await oauthApi.userAuthorizeUrl(account.code, redirectUri)
    window.location.href = url
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '无法发起关联')
    oauthBusy.value = ''
  }
}
function askUnlink(account: UserOAuthAccount) {
  oauthUnlinkTarget.value = account
  oauthUnlinkOpen.value = true
}
async function confirmUnlink() {
  const account = oauthUnlinkTarget.value
  if (!account) return
  oauthBusy.value = account.code
  try {
    await oauthApi.unlinkAccount(account.code)
    toast.success(`已解绑 ${account.name} 账号`)
    oauthUnlinkOpen.value = false
    await loadOAuthAccounts()
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '解绑失败')
  } finally {
    oauthBusy.value = ''
  }
}
onMounted(loadOAuthAccounts)
const autoWebSearch = computed(() => Boolean(userStore.profile?.autoWebSearch))
const savingPreference = ref(false)

function handleTwoFactor() {
  if (!siteStore.twoFactorEnabled) {
    toast.info('两步验证功能未启用')
    return
  }
  openSecurity('twofa')
}

function openSecurity(mode: typeof securityMode.value) {
  securityMode.value = mode
  securityOpen.value = true
}

function onProfileUpdated(profile: any) {
  userStore.setProfile(profile)
}

async function changeAutoWebSearch(value: boolean) {
  savingPreference.value = true
  try {
    const profile = await userApi.updatePreferences({ autoWebSearch: value })
    userStore.setProfile(profile)
    toast.success(value ? '已开启默认联网搜索' : '已关闭默认联网搜索')
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '保存设置失败')
  } finally {
    savingPreference.value = false
  }
}

const languages: { value: LocaleType, label: string }[] = [
  { value: 'zhCn', label: '简体中文' },
  { value: 'enUs', label: 'English' },
]

// 点击事件
function handleCreateTeam() {
  void router.push('/settings/teams?create=1')
}
function handleMyTeams() {
  void router.push('/settings/teams')
}
function handleModelList() {
  openSecurity('models')
}
function handleHelp() {
  toast.warning('暂不可用，管理员未配置使用帮助功能')
}
function handleFeedback() {
  toast.warning('暂不可用，管理员未配置意见反馈功能')
}
function handleAgreement() {
  router.push('/legal/terms')
}
function handlePrivacy() {
  router.push('/legal/privacy')
}
function handleLicense() {
  router.push('/legal/licenses')
}
async function handleLogout() {
  await userStore.logout()
  toast.success('已退出登录')
  await router.replace('/sign')
}
</script>

<style scoped></style>
