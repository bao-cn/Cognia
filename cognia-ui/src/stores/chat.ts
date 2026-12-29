import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { useStorage } from '@vueuse/core'
import { API_BASE } from '@/lib/api-base'
import { useUserStore } from './user'
import { chatApi } from '@/api'
import type { ChatConversation } from '@/types/api'

export function useConversationPage(archived = false, workspaceId?: string) {
  const items = ref<ChatConversation[]>([])
  const loading = ref(false)
  const more = ref(true)
  const error = ref('')
  let seq = 0
  let offset = 0
  async function load(append = false) {
    if (append && (loading.value || !more.value)) return
    const request = ++seq
    loading.value = true
    error.value = ''
    if (!append) offset = 0
    try {
      const page = await chatApi.conversations(archived, offset, workspaceId)
      if (seq !== request) return
      const all = new Map((append ? items.value : []).map(item => [String(item.id), item]))
      for (const item of page) all.set(String(item.id), item)
      items.value = [...all.values()]
      offset += page.length
      more.value = page.length === 30
    } catch (e) {
      if (seq === request) error.value = e instanceof Error ? e.message : '加载对话失败'
    } finally {
      if (seq === request) loading.value = false
    }
  }
  return { items, loading, more, error, load }
}

export const useChatStore = defineStore('chat', () => {
  const recent = useConversationPage()
  const user = useUserStore()
  // Store only IDs, so a workspace can show unread activity outside the loaded pages.
  const unread = useStorage<Record<string, string>>(
    () => 'cognia:agent-unread:' + API_BASE + ':' + (user.profile?.id ?? ''), {}, undefined, {
      writeDefaults: false, flush: 'sync',
      serializer: {
        read(raw) {
          const saved = JSON.parse(raw)
          // Older clients only kept conversation IDs. Fill in their workspace as lists load.
          return Array.isArray(saved) ? Object.fromEntries(saved.map(id => [id, ''])) : saved
        },
        write: value => JSON.stringify(value),
      },
    })
  function indexUnread(items: Pick<ChatConversation, 'id' | 'workspaceId'>[]) {
    const updates: Record<string, string> = {}
    for (const item of items) {
      const workspace = item.workspaceId ?? 'default'
      if (Object.hasOwn(unread.value, item.id) && unread.value[item.id] !== workspace)
        updates[item.id] = workspace
    }
    if (Object.keys(updates).length) unread.value = { ...unread.value, ...updates }
  }
  watch(recent.items, indexUnread)
  const activeConversationId = ref<string | null>(null)
  const activeTitle = ref('新对话')
  const revision = ref(0)
  function setActiveConversation(id: string | null, title: string) {
    activeConversationId.value = id
    activeTitle.value = title.trim() || '新对话'
  }
  async function loadConversations() {
    revision.value++
    await recent.load()
  }
  async function archiveConversation(id: string) {
    await chatApi.archiveConversation(id, true)
    indexUnread([{ id, workspaceId: '' }])
    if (String(activeConversationId.value) === String(id)) setActiveConversation(null, '新对话')
    await loadConversations()
  }
  return {
    unread, indexUnread, activeConversationId, activeTitle, revision, setActiveConversation, loadConversations, archiveConversation,
    conversations: recent.items, loading: recent.loading, more: recent.more, error: recent.error,
    loadMore: () => recent.load(true),
  }
})
