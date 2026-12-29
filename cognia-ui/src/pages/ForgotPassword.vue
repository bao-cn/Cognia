<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { authApi } from '@/api'
import { useSiteStore } from '@/stores/site'
import TurnstileWidget from '@/components/TurnstileWidget.vue'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'

const route = useRoute()
const router = useRouter()
const siteStore = useSiteStore()

const form = reactive({
  account: typeof route.query.account === 'string' ? route.query.account : '',
  code: '',
  newPassword: '',
  confirmPassword: '',
})
const errors = reactive<Record<string, string | undefined>>({})
const sending = ref(false)
const submitting = ref(false)
const countdown = ref(0)
const devCode = ref('')
const turnstileToken = ref('')
const turnstileError = ref('')
const turnstileRef = ref<InstanceType<typeof TurnstileWidget> | null>(null)
let timer: ReturnType<typeof setInterval> | null = null

const turnstileRequired = computed(() => siteStore.loginCaptchaEnabled
  && siteStore.turnstileConfigured
  && Boolean(siteStore.turnstileSiteKey))

function stopCountdown(): void {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

function startCountdown(seconds: number): void {
  stopCountdown()
  countdown.value = Math.max(1, seconds)
  timer = setInterval(() => {
    countdown.value -= 1
    if (countdown.value <= 0) stopCountdown()
  }, 1000)
}

function handleVerified(token: string): void {
  turnstileToken.value = token
  turnstileError.value = ''
}

function handleExpired(): void {
  turnstileToken.value = ''
}

function handleError(message: string): void {
  turnstileToken.value = ''
  turnstileError.value = message
}

async function sendCode(): Promise<void> {
  errors.account = undefined
  if (!form.account.trim()) {
    errors.account = '请输入用户名或邮箱'
    return
  }
  if (turnstileRequired.value && !turnstileToken.value) {
    toast.warning('请先完成人机验证')
    return
  }
  sending.value = true
  try {
    const result = await authApi.sendPasswordResetCode(
      form.account.trim(),
      turnstileRequired.value ? turnstileToken.value : undefined,
    )
    startCountdown(result.resendAfterSeconds || 60)
    toast.success(result.message || '如果该账户存在且已绑定邮箱，验证码将发送到该邮箱')
    if (result.devCode) {
      devCode.value = result.devCode
      toast.info(`开发环境验证码：${result.devCode}`, { duration: 15000 })
    }
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '验证码发送失败')
  } finally {
    sending.value = false
    turnstileToken.value = ''
    turnstileRef.value?.reset()
  }
}

async function submit(): Promise<void> {
  errors.account = undefined
  errors.code = undefined
  errors.newPassword = undefined
  errors.confirmPassword = undefined
  if (!form.account.trim()) errors.account = '请输入用户名或邮箱'
  if (!/^\d{6}$/.test(form.code.trim())) errors.code = '请输入 6 位数字验证码'
  if (!/^(?=.*[A-Za-z])(?=.*\d).{8,32}$/.test(form.newPassword)) {
    errors.newPassword = '密码需为 8-32 位，且同时包含字母和数字'
  }
  if (form.newPassword !== form.confirmPassword) errors.confirmPassword = '两次输入的密码不一致'
  if (Object.values(errors).some(Boolean)) return
  submitting.value = true
  try {
    await authApi.resetPassword({
      account: form.account.trim(),
      code: form.code.trim(),
      newPassword: form.newPassword,
    })
    toast.success('密码已重置，请使用新密码登录')
    await router.replace({ path: '/sign', query: { account: form.account.trim() } })
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '密码重置失败')
  } finally {
    submitting.value = false
  }
}

onMounted(() => {
  void siteStore.load(true)
})
onUnmounted(stopCountdown)
</script>

<template>
  <Card>
    <CardHeader class="text-center">
      <CardTitle class="text-xl">忘记密码</CardTitle>
      <CardDescription>通过绑定邮箱验证身份后重置密码</CardDescription>
    </CardHeader>
    <CardContent>
      <div v-if="!siteStore.passwordResetEnabled" class="flex flex-col gap-4 text-center text-sm text-muted-foreground">
        <p>管理员未开启自助重置密码，请联系管理员协助处理。</p>
        <Button variant="outline" @click="router.push('/sign')">返回登录</Button>
      </div>
      <form v-else @submit.prevent="submit">
        <FieldGroup class="gap-3">
          <Field :data-invalid="Boolean(errors.account)">
            <FieldLabel for="reset-account">用户名或邮箱</FieldLabel>
            <Input id="reset-account" v-model="form.account" autocomplete="username" placeholder="admin 或 m@example.com" required />
            <FieldError :errors="[errors.account]" />
          </Field>
          <Field :data-invalid="Boolean(errors.code)">
            <FieldLabel for="reset-code">邮箱验证码</FieldLabel>
            <div class="flex gap-2">
              <Input id="reset-code" v-model="form.code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 位验证码" />
              <Button type="button" variant="outline" class="shrink-0" :disabled="sending || countdown > 0" @click="sendCode">
                <Spinner v-if="sending" class="mr-1.5" />
                {{ countdown > 0 ? `${countdown}s` : '发送验证码' }}
              </Button>
            </div>
            <FieldError :errors="[errors.code]" />
            <FieldDescription v-if="devCode">开发环境验证码：{{ devCode }}</FieldDescription>
          </Field>
          <Field :data-invalid="Boolean(errors.newPassword)">
            <FieldLabel for="reset-password">新密码</FieldLabel>
            <Input id="reset-password" v-model="form.newPassword" type="password" autocomplete="new-password" placeholder="8-32 位，包含字母和数字" required />
            <FieldError :errors="[errors.newPassword]" />
          </Field>
          <Field :data-invalid="Boolean(errors.confirmPassword)">
            <FieldLabel for="reset-confirm">确认新密码</FieldLabel>
            <Input id="reset-confirm" v-model="form.confirmPassword" type="password" autocomplete="new-password" required />
            <FieldError :errors="[errors.confirmPassword]" />
          </Field>
          <div v-if="turnstileRequired" class="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3">
            <TurnstileWidget
              ref="turnstileRef"
              :site-key="siteStore.turnstileSiteKey"
              :region="siteStore.turnstileRegion"
              action="password-reset"
              @verified="handleVerified"
              @expired="handleExpired"
              @error="handleError"
            />
            <p v-if="turnstileError" class="text-xs text-destructive">{{ turnstileError }}</p>
          </div>
          <Button type="submit" :disabled="submitting">
            <Spinner v-if="submitting" class="mr-2" />
            {{ submitting ? '重置中...' : '重置密码' }}
          </Button>
          <FieldDescription class="text-center">
            <router-link to="/sign" class="underline underline-offset-4">返回登录</router-link>
          </FieldDescription>
        </FieldGroup>
      </form>
    </CardContent>
  </Card>
</template>
