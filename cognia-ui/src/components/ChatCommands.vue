<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { CheckIcon, FolderIcon, HashIcon, SettingsIcon, ZapIcon } from '@lucide/vue'
import type { Skill } from '@/types/api'
import { supportsAgent } from '@/api/desktop-agent'
import {
  PromptInputCommand, PromptInputCommandGroup, PromptInputCommandItem, PromptInputCommandList,
} from '@/components/ai-elements/prompt-input'

export interface PickableChannel {
  id: string
  name: string
  ownerLabel: string
  embeddingReady: boolean
}

interface CommandOption {
  key: string
  label: string
  hint: string
  skill?: Skill
  channel?: PickableChannel
}

const props = defineProps<{
  trigger: '/' | '@'
  query: string
  loading: boolean
  skills: Skill[]
  selected: string[]
  channels: PickableChannel[]
  channelIds: string[]
}>()
const emit = defineEmits<{
  pick: [key: string, skill?: Skill]
  channel: [channel: PickableChannel, keepOpen: boolean]
  close: []
}>()
const selectedIndex = ref(0)
const panel = ref<HTMLElement>()
const mentioning = computed(() => props.trigger === '@')
const heading = computed(() => mentioning.value ? '选择知识库频道' : '命令和技能')
const options = computed(() => {
  const list: CommandOption[] = []
  if (mentioning.value) {
    for (const channel of props.channels) {
      if (channel.embeddingReady)
        list.push({ key: channel.id, label: channel.name, hint: channel.ownerLabel, channel })
    }
    return list
  }
  if (supportsAgent) list.push({ key: 'workspace', label: 'workspace', hint: '工作空间与权限' })
  if (props.selected.length) list.push({ key: 'clear', label: 'clear', hint: '清除已插入的技能' })
  for (const skill of props.skills)
    list.push({ key: 'skill-' + skill.id, label: skill.name, hint: '@' + skill.ownerSlug + ' · ' + (skill.description || '技能'), skill })
  list.push({ key: 'skills', label: 'skills', hint: '管理和发现技能' })
  return list
})
const items = computed(() => {
  const q = props.query.toLowerCase()
  if (!q) return options.value
  return options.value.filter(item => (item.label + ' ' + item.hint).toLowerCase().includes(q))
    .sort((a, b) => Number(b.label.toLowerCase().startsWith(q)) - Number(a.label.toLowerCase().startsWith(q)))
})
watch(items, () => { selectedIndex.value = 0 })
watch([items, selectedIndex], () => {
  panel.value?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })

async function choose(index: number, keepOpen = false) {
  const item = items.value[index]
  if (!item) return
  if (!item.channel) {
    emit('pick', item.key, item.skill)
    return
  }
  emit('channel', item.channel, keepOpen)
  if (keepOpen) {
    // Tab clears the filter. Advance from the selected channel in the full list.
    await nextTick()
    const current = items.value.findIndex(entry => entry.key === item.key)
    if (items.value.length) selectedIndex.value = (current + 1) % items.value.length
  }
}
function keydown(event: KeyboardEvent) {
  if (event.shiftKey || !['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(event.key)) return false
  event.preventDefault()
  if (event.key === 'Escape') emit('close')
  else if (event.key === 'Enter' || event.key === 'Tab') {
    if (!props.loading || (!mentioning.value && props.query === 'workspace'))
      void choose(selectedIndex.value, mentioning.value && event.key === 'Tab')
  } else if (items.value.length) {
    const count = items.value.length
    selectedIndex.value = (selectedIndex.value + count + (event.key === 'ArrowDown' ? 1 : -1)) % count
  }
  return true
}
defineExpose({ keydown })
</script>

<template>
  <div ref="panel" class="absolute inset-x-0 bottom-full z-50 mb-2 overflow-hidden rounded-xl border bg-popover shadow-lg" @mousedown.prevent>
    <!-- A fresh listbox keeps Reka from focusing the first checked item after Tab. -->
    <PromptInputCommand :key="mentioning ? channelIds.join(',') : ''" class="h-auto" :aria-label="heading" :highlight-on-hover="false"
      :multiple="mentioning" :model-value="mentioning ? channelIds : ''">
      <PromptInputCommandList class="max-h-[32vh]">
        <PromptInputCommandGroup :heading="heading">
          <PromptInputCommandItem v-for="(item, i) in items" :key="item.key" :value="item.key"
            :data-current="selectedIndex === i" class="cursor-pointer"
            :class="selectedIndex === i ? 'bg-accent text-accent-foreground' : 'data-[highlighted]:bg-transparent data-[highlighted]:text-inherit'"
            @mousemove="selectedIndex = i" @select="choose(i)">
            <HashIcon v-if="item.channel" />
            <ZapIcon v-else-if="item.skill" />
            <FolderIcon v-else-if="item.key === 'workspace'" />
            <SettingsIcon v-else />
            <span data-i18n-skip class="max-w-[45%] truncate font-medium">{{ trigger }}{{ item.label }}</span>
            <span class="min-w-0 truncate text-xs text-muted-foreground">{{ item.hint }}</span>
            <CheckIcon v-if="item.channel && channelIds.includes(item.key) || item.skill && selected.includes(item.skill.id)" class="ml-auto text-foreground" />
          </PromptInputCommandItem>
        </PromptInputCommandGroup>
        <p v-if="loading || !items.length" class="p-3 text-xs text-muted-foreground">
          {{ mentioning ? (loading ? '正在加载频道…' : '没有匹配的频道') : (loading ? '正在加载技能…' : '没有匹配的技能或命令') }}
        </p>
      </PromptInputCommandList>
      <div class="border-t px-3 py-2 text-xs text-muted-foreground">
        {{ mentioning ? '↑↓ 选择 · Tab 多选 · Enter 完成 · Esc 关闭' : '↑↓ 选择 · Enter 应用 · Esc 关闭' }}
      </div>
    </PromptInputCommand>
  </div>
</template>
