<script setup lang="ts">
import { ref } from 'vue'
import { toast } from 'vue-sonner'
import { oauthClients, type ClientGrant, type OAuthClient } from '@/api/oauth-clients'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import OAuthList from './OAuthList.vue'

const props = defineProps<{ app: OAuthClient; editable: boolean }>()
const emit = defineEmits<{ close: []; changed: [] }>()
const list = ref<{ refresh(): void }>()
const hasGrants = ref(props.app.grantCount > 0)
const target = ref<ClientGrant | 'all'>()
const saving = ref(false)
const error = ref('')
const date = (ms: number) => new Date(Number(ms)).toLocaleString()
async function fetchPage(page: number, keyword: string) {
  const data = await oauthClients.grants(props.app.clientId, page, keyword)
  if (!keyword || data.total) hasGrants.value = data.total > 0
  return data
}
function confirm(grant: ClientGrant | 'all') {
  error.value = ''
  target.value = grant
}
async function revoke() {
  if (!props.editable || saving.value || !target.value) return
  saving.value = true
  try {
    if (target.value === 'all') {
      await oauthClients.revokeAll(props.app.clientId)
      hasGrants.value = false
    } else await oauthClients.revoke(props.app.clientId, target.value.id)
    target.value = undefined
    toast.success('授权已撤销', { position: 'top-center' })
    emit('changed')
    list.value?.refresh()
  } catch (e) {
    error.value = e instanceof Error ? e.message : '撤销失败，请重试'
  } finally { saving.value = false }
}
</script>

<template>
  <Dialog open @update:open="open => { if (!open && !target) emit('close') }">
    <DialogContent class="max-h-[90dvh] min-w-0 overflow-y-auto overscroll-contain motion-reduce:animate-none sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle class="break-all pe-5">用户授权 · <bdi>{{ app.clientName }}</bdi></DialogTitle>
        <DialogDescription class="break-all">仅显示有效授权。同一用户可以多次授权。</DialogDescription>
      </DialogHeader>
      <OAuthList ref="list" :fetch-page="fetchPage" search-label="搜索用户名" empty="该客户端暂无有效授权。">
        <template #default="{ rows }">
          <article v-for="grant in rows" :key="grant.id" class="grid min-w-0 gap-2 p-3 text-sm">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <bdi class="break-all font-medium">@{{ grant.username }}</bdi>
              <Button v-if="editable" size="sm" variant="outline" class="text-destructive" @click="confirm(grant)">撤销授权</Button>
            </div>
            <code class="break-all text-xs">{{ grant.redirectUri }}</code>
            <div class="flex flex-wrap gap-1.5">
              <Badge v-for="scope in grant.scopes" :key="scope" variant="secondary" class="font-mono">{{ scope }}</Badge>
            </div>
            <p class="text-xs leading-5 tabular-nums text-muted-foreground">{{ date(grant.issuedAt) }} 授权 · {{ date(grant.expiresAt) }} 到期</p>
          </article>
        </template>
      </OAuthList>
      <DialogFooter>
        <Button v-if="editable && hasGrants" variant="outline" class="text-destructive" @click="confirm('all')">撤销全部授权</Button>
        <Button variant="outline" @click="emit('close')">关闭</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
  <Dialog :open="!!target" @update:open="open => { if (!open && !saving) target = undefined }">
    <DialogContent class="max-h-[88dvh] min-w-0 overflow-y-auto overscroll-contain motion-reduce:animate-none" :show-close-button="!saving">
      <DialogHeader>
        <DialogTitle class="break-all pe-5">{{ target === 'all' ? '撤销全部用户授权？' : '撤销 @' + target?.username + ' 的这次授权？' }}</DialogTitle>
        <DialogDescription class="break-all">
          「{{ app.clientName }}」{{ target === 'all' ? '的全部授权都将失效，包括当前筛选结果之外的授权。' : '的这次授权将立即失效，其他授权不受影响。' }}用户需要重新授权才能恢复访问。
        </DialogDescription>
      </DialogHeader>
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <DialogFooter>
        <Button variant="outline" :disabled="saving" @click="target = undefined">取消</Button>
        <Button variant="destructive" :disabled="saving" @click="revoke">{{ target === 'all' ? '撤销全部授权' : '撤销授权' }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
