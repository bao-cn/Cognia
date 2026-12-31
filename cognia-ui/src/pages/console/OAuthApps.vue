<script setup lang="ts">
import { computed, ref } from 'vue'
import { IconBook, IconCopy, IconKey, IconPlus } from '@tabler/icons-vue'
import { toast } from 'vue-sonner'
import { oauthClients, type IssuedClient, type OAuthClient } from '@/api/oauth-clients'
import { useUserStore } from '@/stores/user'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import OAuthList from './oauth/OAuthList.vue'
import OAuthEditor from './oauth/OAuthEditor.vue'
import OAuthGrants from './oauth/OAuthGrants.vue'
import OAuthSecret from './oauth/OAuthSecret.vue'
import McpGuide from './oauth/McpGuide.vue'

const user = useUserStore()
const editable = computed(() => user.hasPermission('settings:update'))
const list = ref<{ refresh(): void; search(keyword: string): void }>()
const editing = ref<OAuthClient | 'new'>()
const selected = ref<OAuthClient>()
const deleting = ref<OAuthClient>()
const credentials = ref<IssuedClient>()
const guide = ref<OAuthClient | 'examples'>()
const saving = ref(false)
const deleteError = ref('')

async function copy(id: string) {
  try {
    await navigator.clipboard.writeText(id)
    toast.success('已复制客户端 ID')
  } catch {
    toast.error('无法访问剪贴板，请选中客户端 ID 手动复制')
  }
}
function saved(issued?: IssuedClient) {
  if (issued?.clientSecret) credentials.value = issued
  if (editing.value === 'new') list.value?.search('')
  else list.value?.refresh()
  editing.value = undefined
}
async function remove() {
  if (!deleting.value || !editable.value || saving.value) return
  saving.value = true
  try {
    await oauthClients.remove(deleting.value)
    deleting.value = undefined
    list.value?.refresh()
    toast.success('已删除客户端并撤销全部授权')
  } catch (e) {
    deleteError.value = e instanceof Error ? e.message : '删除失败，请重试'
  } finally { saving.value = false }
}
</script>

<template>
  <div class="flex min-w-0 flex-col gap-4 p-4 md:p-6">
    <header class="flex flex-wrap items-center gap-3">
      <div class="me-auto space-y-1">
        <h1 class="flex items-center gap-2 text-xl font-semibold"><IconKey class="size-5" />OAuth 应用管理</h1>
        <p class="text-sm text-muted-foreground">管理访问 Cognia MCP 服务的客户端及用户授权。{{ editable ? '' : '当前账号仅可查看。' }}</p>
      </div>
      <Button variant="outline" size="sm" @click="guide = 'examples'"><IconBook />MCP 接入指南</Button>
      <Button v-if="editable" size="sm" @click="editing = 'new'"><IconPlus />创建客户端</Button>
    </header>

    <OAuthList ref="list" :fetch-page="oauthClients.list" search-label="搜索应用名称或客户端 ID"
      :empty="editable ? '暂无应用。创建客户端，或等待 MCP 客户端动态注册。' : '暂无已注册的应用。'">
      <template #default="{ rows }">
        <article v-for="app in rows" :key="app.clientId" class="flex min-w-0 flex-wrap items-center gap-4 p-4">
          <div class="grid min-w-0 flex-1 basis-80 gap-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="min-w-0 break-all text-sm font-semibold"><bdi data-i18n-skip>{{ app.clientName }}</bdi></h2>
              <Badge :variant="app.enabled ? 'secondary' : 'outline'">{{ app.enabled ? '已启用' : '已停用' }}</Badge>
              <Badge variant="outline">{{ app.clientType === 'CONFIDENTIAL' ? '机密客户端' : '公开客户端' }}</Badge>
              <span class="text-xs text-muted-foreground">
                {{ app.expiresAt ? '动态注册 · ' + new Date(Number(app.expiresAt)).toLocaleString() + ' 到期' : '管理员创建' }}
              </span>
            </div>
            <div class="flex items-center gap-1">
              <code data-i18n-skip class="select-all break-all text-xs">{{ app.clientId }}</code>
              <Button variant="ghost" size="icon-sm" :aria-label="'复制 ' + app.clientName + ' 的客户端 ID'" @click="copy(app.clientId)">
                <IconCopy />
              </Button>
            </div>
            <p class="text-xs text-muted-foreground">{{ app.redirectUris.length }} 个回调地址 · {{ app.scopes.length }} 项授权范围</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" @click="guide = app">接入配置</Button>
            <Button variant="outline" size="sm" @click="selected = app">用户授权 ({{ app.grantCount }})</Button>
            <Button variant="outline" size="sm" @click="editing = app">{{ editable ? '编辑' : '查看配置' }}</Button>
            <Button v-if="editable && app.clientType === 'CONFIDENTIAL'" variant="outline" size="sm"
              @click="credentials = app">重置密钥</Button>
            <Button v-if="editable" variant="ghost" size="sm" class="text-destructive" @click="deleteError = ''; deleting = app">删除</Button>
          </div>
        </article>
      </template>
    </OAuthList>

    <McpGuide v-if="guide" :app="guide === 'examples' ? undefined : guide" @close="guide = undefined" />
    <OAuthEditor v-if="editing" :app="editing === 'new' ? undefined : editing" :editable="editable"
      @close="editing = undefined" @saved="saved" />
    <OAuthSecret v-if="editable && credentials" :app="credentials"
      @close="credentials = undefined" @reset="list?.refresh()" />
    <OAuthGrants v-if="selected" :app="selected" :editable="editable"
      @close="selected = undefined" @changed="list?.refresh()" />
    <Dialog :open="!!deleting" @update:open="open => { if (!open && !saving) deleting = undefined }">
      <DialogContent class="min-w-0 max-h-[88dvh] overflow-y-auto overscroll-contain motion-reduce:animate-none">
        <DialogHeader>
          <DialogTitle class="break-all pe-5">删除客户端「{{ deleting?.clientName }}」？</DialogTitle>
          <DialogDescription>该客户端 ID 将永久失效，所有用户授权将立即撤销。此操作无法撤销。</DialogDescription>
        </DialogHeader>
        <code class="break-all text-xs">{{ deleting?.clientId }}</code>
        <p v-if="deleteError" role="alert" class="text-sm text-destructive">{{ deleteError }}</p>
        <DialogFooter>
          <Button variant="outline" :disabled="saving" @click="deleting = undefined">取消</Button>
          <Button variant="destructive" :disabled="saving" @click="remove">删除客户端</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
