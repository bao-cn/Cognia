<script setup lang="ts">
import { watch, ref, computed } from 'vue'
import { useRoute } from 'vue-router'
import type { WorkspacePreview } from '@/api/chat'
import { IconChevronDown } from '@tabler/icons-vue'
import { useChatTasks } from '@/stores/chat-tasks'
import { useChatStore, useConversationPage } from '@/stores/chat'
import { SidebarMenu } from '@/components/ui/sidebar'
import ConversationRow from './ConversationRow.vue'

const props = defineProps<{ workspaceId: string, expanded: boolean, preview: WorkspacePreview[] }>()
const route = useRoute()
const chat = useChatStore()
const { items, loading, error, load } = useConversationPage(false, props.workspaceId)
const list = ref<HTMLElement>()
const showAll = ref(false)
const tasks = useChatTasks()
const visible = computed(() => tasks.withRunning(
  showAll.value && items.value.length ? items.value : props.preview, props.workspaceId,
))
const hasMore = computed(() => props.preview[0]?.more || showAll.value)
watch(() => props.expanded, value => {
  if (!value) showAll.value = false
})
watch([showAll, () => chat.revision], ([all]) => {
  if (all) void load()
  else items.value = []
})

// Only expanded lists can overflow the scroll area. Keep a status on the
// workspace if the relevant row is outside the viewport or on a later page.
const inView = ref(new Set<string>())
const visibleIds = computed(() => {
  if (!props.expanded) return new Set<string>()
  return showAll.value ? inView.value : new Set(visible.value.map(item => String(item.id)))
})
watch(items, chat.indexUnread)
watch([list, visible, showAll, () => props.expanded], ([root, , all, expanded], _, cleanup) => {
  const ids = new Set<string>()
  inView.value = ids
  if (!root || !all || !expanded) return
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const id = (entry.target as HTMLElement).dataset.conversationId!
      if (entry.intersectionRatio >= 0.5) ids.add(id)
      else ids.delete(id)
    }
    inView.value = new Set(ids)
  }, { root, threshold: 0.5 })
  for (const row of root.querySelectorAll('[data-conversation-id]')) observer.observe(row)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })

const selected = computed(() => props.expanded && visible.value.find(item => String(item.id) === String(route.params.conversationId)))
watch(selected, item => {
  if (item) chat.setActiveConversation(item.id, item.title)
})
watch(() => selected.value && selected.value.id, id => {
  if (id) list.value?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })
function onScroll(event: Event) {
  const el = event.currentTarget as HTMLElement
  if (showAll.value && !error.value && el.scrollTop + el.clientHeight >= el.scrollHeight - 80) void load(true)
}
</script>

<template>
  <slot :visible-ids="visibleIds" />
  <div class="grid transition-[grid-template-rows,opacity] duration-300 ease-in-out"
    :class="expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'" :inert="!expanded">
    <div class="min-h-0 overflow-hidden">
      <div ref="list" :data-workspace="workspaceId" class="ml-3 max-h-44 overflow-y-auto border-l pl-2" @scroll.passive="onScroll">
        <SidebarMenu>
          <ConversationRow v-for="item in visible" :key="item.id" :item="item" compact />
        </SidebarMenu>
        <button v-if="error" class="px-2 py-1 text-xs" @click="load()">加载失败，重试</button>
      </div>
      <button v-if="hasMore" type="button" :aria-expanded="showAll" :disabled="loading"
        class="ml-6 flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
        @click="showAll = !showAll">
        <IconChevronDown class="size-3.5 transition-transform duration-300" :class="{ 'rotate-180': showAll }" />
        {{ showAll ? '收起' : '展开更多' }}
      </button>
    </div>
  </div>
</template>
