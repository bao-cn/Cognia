<script setup lang="ts">
import { ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { mcpApi, scopeLabels, type McpGrant, type Scope } from '@/api/mcp'

const open = defineModel<boolean>('open')
const endpoint = ref('')
const grants = ref<McpGrant[]>([])
const loading = ref(false)
const saving = ref('')
const error = ref('')
let sequence = 0
async function load() {
  const current = ++sequence
  loading.value = true
  error.value = ''
  try {
    const data = await mcpApi.grants()
    if (current !== sequence) return
    endpoint.value = data.endpoint
    grants.value = data.grants
  } catch (e) {
    if (current === sequence) error.value = e instanceof Error ? e.message : '无法读取授权记录'
  } finally {
    if (current === sequence) loading.value = false
  }
}
watch(open, show => {
  if (show) void load()
  else sequence++
})
async function revoke(id: string) {
  saving.value = id
  try {
    await mcpApi.revoke(id)
    grants.value = grants.value.filter(g => g.id !== id)
    toast.success('已撤销授权')
  } catch (e) {
    toast.error(e instanceof Error ? e.message : '撤销失败')
  } finally {
    saving.value = ''
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[88dvh] min-w-0 overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>MCP 客户端授权</DialogTitle>
        <DialogDescription>在支持 OAuth 的客户端中添加以下 Streamable HTTP 地址。撤销后客户端需要重新授权。</DialogDescription>
      </DialogHeader>
      <Spinner v-if="loading" class="mx-auto my-8" />
      <div v-else-if="error" role="alert" class="text-sm text-destructive">
        {{ error }} <Button variant="link" @click="load">重试</Button>
      </div>
      <template v-else>
        <code class="select-all break-all rounded-md bg-muted px-3 py-2 text-sm">{{ endpoint }}</code>
        <p v-if="!grants.length" class="py-6 text-center text-sm text-muted-foreground">暂无已授权的客户端</p>
        <div v-else class="min-w-0 divide-y rounded-xl border">
          <article v-for="g in grants" :key="g.id" class="space-y-2 p-4 text-sm">
            <div class="flex items-center justify-between gap-3">
              <bdi class="break-all font-medium">{{ g.clientName }}</bdi>
              <Button variant="outline" size="sm" class="text-destructive" :disabled="!!saving" @click="revoke(g.id)">
                <Spinner v-if="saving === g.id" />撤销授权
              </Button>
            </div>
            <bdi dir="ltr" class="block break-all font-mono text-xs">{{ g.redirectUri }}</bdi>
            <ul class="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
              <li v-for="scope in g.scope.split(' ')" :key="scope">{{ scopeLabels[scope as Scope] }}</li>
            </ul>
            <p class="text-xs text-muted-foreground">{{ new Date(Number(g.expiresAt)).toLocaleString() }} 到期</p>
          </article>
        </div>
      </template>
    </DialogContent>
  </Dialog>
</template>
