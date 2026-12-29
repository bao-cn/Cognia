import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { getWorkspace, supportsAgent, type Download } from '@/api/desktop-agent'
import { chatApi } from '@/api/chat'
import { useChatStore } from './chat'
import { useUserStore } from './user'
import type { Workspace } from '../../electron/policy'
import type { WorkspaceAction } from '../../electron/workspace'

export const useWorkspaces = defineStore('workspaces', () => {
  const user = useUserStore()
  const chat = useChatStore()
  const route = useRoute()
  const router = useRouter()
  const account = computed(() => String(user.profile?.id ?? ''))
  const downloads = new Map<string, Download[]>()
  const space = ref<Workspace>()
  // The conversation can belong to a project registered on another device.
  // Falling back to a local folder must never change its mode or ownership.
  const conversationSpace = ref('default')
  const visible = computed(() => (space.value?.entries ?? []).filter(e => !e.archived))
  const archived = computed(() => (space.value?.entries ?? []).filter(e => e.archived))
  const archivedIds = computed(() => new Set(archived.value.map(e => e.id)))
  const settingsOpen = ref(false)
  const moving = ref(false)
  const loading = ref(false)
  const error = ref('')
  const unavailable = computed(() => moving.value || loading.value)
  let pending: Promise<boolean> = Promise.resolve(true)
  function update(action: WorkspaceAction) {
    const id = account.value
    if (!supportsAgent || !id) return Promise.resolve(false)
    loading.value = true
    const request = pending.then(async () => {
      if (account.value !== id) return false
      error.value = ''
      try {
        const result = await getWorkspace(id, action)
        if (account.value !== id) return false
        space.value = result
        return true
      } catch (e) {
        if (account.value === id) {
          error.value = e instanceof Error ? e.message : '无法访问工作空间'
          toast.error(error.value)
        }
        return false
      }
    })
    pending = request
    void request.finally(() => { if (pending === request) loading.value = false })
    return request
  }
  async function follow(workspaceId = 'default') {
    if (workspaceId === 'ordinary') workspaceId = 'default'
    conversationSpace.value = workspaceId
    await pending
    if (conversationSpace.value !== workspaceId) return false
    const entry = space.value?.entries.find(item => item.id === workspaceId)
    if (!entry && workspaceId !== 'default')
      toast.info('此项目未配置在本机，当前使用默认工作空间。可将对话移动到本机项目。')
    const id = entry?.id ?? 'default'
    return space.value?.id === id || update({ select: id })
  }
  async function setArchived(id: string, value: boolean) {
    if (id === 'default' || unavailable.value || !await update({ archive: id, archived: value })) return
    if (value && conversationSpace.value === id && ['Chat', 'ChatConversation'].includes(String(route.name)))
      await router.push({ name: 'Chat' })
    toast.success(value ? '工作空间已归档' : '工作空间已恢复')
  }
  async function createConversation(id: string) {
    await pending
    if (moving.value || !visible.value.some(entry => entry.id === id)) return
    // A blank composer is a route, never a server conversation.
    if (route.name === 'Chat' && (route.query.workspace ?? 'default') === id) {
      window.dispatchEvent(new CustomEvent('chat:reset'))
    } else {
      await router.push({ name: 'Chat', query: id === 'default' ? {} : { workspace: id } })
    }
  }
  async function move(id: string, workspaceId: string) {
    if (unavailable.value || !visible.value.some(entry => entry.id === workspaceId)) return
    moving.value = true
    try {
      await chatApi.moveConversation(id, workspaceId)
      chat.indexUnread([{ id, workspaceId }])
      if (String(route.params.conversationId) === id) await follow(workspaceId)
      await chat.loadConversations()
      toast.success('已移动对话')
    } catch (e) { toast.error(e instanceof Error ? e.message : '移动对话失败') }
    finally { moving.value = false }
  }
  async function remove(id: string) {
    if (id === 'default' || unavailable.value || !space.value?.entries.some(entry => entry.id === id)) return false
    moving.value = true
    try {
      // Move archived and unloaded conversations as well, before dropping the local reference.
      await chatApi.resetWorkspace(id)
      chat.indexUnread(Object.keys(chat.unread).filter(chatId => chat.unread[chatId] === id)
        .map(chatId => ({ id: chatId, workspaceId: 'default' })))
      const removed = await update({ remove: id })
      if (removed && conversationSpace.value === id) conversationSpace.value = 'default'
      if (removed && route.query.workspace === id) await router.replace({ name: 'Chat', query: { workspace: 'default' } })
      await chat.loadConversations()
      return removed
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '删除工作空间失败')
      return false
    } finally { moving.value = false }
  }
  if (supportsAgent) watch(account, id => {
    downloads.clear()
    conversationSpace.value = 'default'
    space.value = undefined
    settingsOpen.value = false
    error.value = ''
    if (id) void update('get')
  }, { immediate: true })
  return { account, downloads, space, visible, archived, archivedIds, setArchived, conversationSpace, settingsOpen, loading, error, moving, unavailable, update, createConversation, follow, move, remove }
})
