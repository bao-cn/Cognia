<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Spinner } from '@/components/ui/spinner'
import { mcpApi, scopeLabels, type McpConsent, type Scope } from '@/api/mcp'

const id = useRoute().query.request
const consent = ref<McpConsent>()
const error = ref('')
const busy = ref(false)
const choices = ref<Partial<Record<Scope, boolean>>>({})
const selected = computed(() => consent.value?.scopes.filter(scope => choices.value[scope]) ?? [])

onMounted(async () => {
  if (window.self !== window.top || typeof id !== 'string' || !/^[\w-]{43}$/.test(id)) {
    error.value = '无法打开此授权请求，请返回客户端重新连接。'
    return
  }
  try {
    consent.value = await mcpApi.consent(id)
    choices.value['channels:read'] = true
  } catch (e) {
    error.value = e instanceof Error ? e.message : '无法读取授权请求'
  }
})

async function decide(allow: boolean) {
  if (busy.value || typeof id !== 'string' || !consent.value) return
  busy.value = true
  try {
    const target = await mcpApi.decide(id, consent.value.username, allow, selected.value)
    window.location.replace(target)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '授权失败，请重新连接'
    busy.value = false
  }
}
</script>

<template>
  <main class="grid min-h-dvh place-items-center bg-background px-4 py-10 text-foreground">
    <section class="w-full min-w-0 max-w-md rounded-xl border bg-card p-6 shadow-sm">
      <h1 class="text-xl font-semibold">授权 MCP 客户端</h1>
      <p v-if="error" role="alert" class="mt-4 text-sm text-destructive">{{ error }}</p>
      <Spinner v-else-if="!consent" class="mx-auto my-8" />
      <template v-else>
        <p class="mt-3 text-sm leading-6"><bdi class="break-all font-semibold">{{ consent.clientName }}</bdi>
          请求访问你的 Cognia 账户 @{{ consent.username }}。</p>
        <p class="mt-3 text-sm">{{ consent.dynamic ? '该客户端由外部应用动态注册，名称由对方填写。' : '该客户端由本站管理员创建。' }}请核对以下信息，仅授权给信任的应用。</p>
        <dl class="mt-3 grid gap-1 text-xs">
          <dt class="text-muted-foreground">客户端 ID</dt>
          <dd dir="ltr" class="select-all break-all font-mono">{{ consent.clientId }}</dd>
          <dt class="mt-2 text-muted-foreground">回调地址</dt>
          <dd dir="ltr" class="break-all font-mono text-sm">{{ consent.redirectUri }}</dd>
        </dl>
        <fieldset class="my-5 grid gap-3 border-y py-4">
          <legend class="sr-only">选择允许的操作</legend>
          <label v-for="scope in consent.scopes" :key="scope" class="flex items-start gap-3 text-sm leading-5">
            <Checkbox v-model="choices[scope]" class="mt-0.5" :disabled="busy" />
            {{ scopeLabels[scope] }}
          </label>
        </fieldset>
        <p class="text-xs leading-5 text-muted-foreground">权限仅限当前账户可执行的操作，不包含对话和模型访问。授权最长有效 30 天，可随时在账户设置中撤销。</p>
        <div class="mt-6 flex justify-end gap-2">
          <Button variant="outline" :disabled="busy" @click="decide(false)">拒绝</Button>
          <Button :disabled="busy || !selected.length" @click="decide(true)">
            <Spinner v-if="busy" />允许所选权限
          </Button>
        </div>
      </template>
    </section>
  </main>
</template>
