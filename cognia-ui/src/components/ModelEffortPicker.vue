<script setup lang="ts">
import { computed, ref } from 'vue'
import { CheckIcon, ChevronDownIcon } from '@lucide/vue'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { InputGroupButton } from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { effortLabel, effortLevels } from '@/lib/model-effort'
import type { PublicChatModel } from '@/types/api'

const props = defineProps<{ current: PublicChatModel, models: PublicChatModel[], disabled: boolean }>()
const model = defineModel<string>({ required: true })
const effort = defineModel<string>('effort', { required: true })
const open = ref(false)
const levels = computed(() => props.current.thinking ? effortLevels(props.current) : [])
const providers = computed(() => {
  const groups = new Map<string, PublicChatModel[]>()
  for (const item of props.models) {
    if (!groups.has(item.provider)) groups.set(item.provider, [])
    groups.get(item.provider)!.push(item)
  }
  return Array.from(groups, ([name, models]) => ({ name, models }))
})

function choose(item: PublicChatModel) {
  model.value = String(item.id)
  open.value = false
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <InputGroupButton type="button" size="sm" variant="ghost" :disabled="disabled"
        data-slot="model-effort-trigger" class="ml-auto min-w-0 max-w-[min(48vw,19rem)] gap-1.5 rounded-full"
        :aria-label="'模型 ' + current.name + (current.thinking ? '，推理强度 ' + effortLabel(effort) : '')">
        <span class="truncate" data-i18n-skip>{{ current.name }}</span>
        <span v-if="current.thinking" class="max-w-20 shrink-0 truncate border-l pl-1.5 text-xs text-muted-foreground">{{ effortLabel(effort) }}</span>
        <ChevronDownIcon class="size-3.5 text-muted-foreground" />
      </InputGroupButton>
    </PopoverTrigger>
    <PopoverContent side="top" align="end" :side-offset="8" :collision-padding="12"
      class="flex max-h-(--reka-popover-content-available-height) w-80 flex-col overflow-hidden rounded-xl p-0"
      aria-label="模型与推理强度" data-model-effort>
      <Command class="h-auto min-h-0 rounded-none" :model-value="model" aria-label="选择模型">
        <CommandInput placeholder="搜索模型" aria-label="搜索模型" />
        <CommandList class="max-h-[min(38dvh,18rem)]">
          <CommandEmpty>没有匹配的模型</CommandEmpty>
          <CommandGroup v-for="provider in providers" :key="provider.name" :heading="provider.name">
            <CommandItem v-for="item in provider.models" :key="item.id" :value="String(item.id)"
              class="cursor-pointer rounded-md py-2" @select="choose(item)">
              <span data-i18n-skip class="min-w-0 flex-1 truncate" :title="item.name">{{ item.name }}</span>
              <CheckIcon v-if="String(item.id) === model" class="text-foreground" />
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
      <div v-if="levels.length > 1" class="max-h-[35dvh] shrink-0 overflow-y-auto border-t p-3">
        <fieldset class="min-w-0">
          <legend class="mb-2 text-xs font-medium text-muted-foreground">推理强度</legend>
          <div class="flex flex-wrap gap-0.5 rounded-lg bg-muted p-0.5">
            <label v-for="level in levels" :key="level"
              class="flex min-w-9 flex-auto cursor-pointer items-center justify-center rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground has-checked:bg-background has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring">
              <input v-model="effort" type="radio" name="reasoning-effort" :value="level" class="sr-only" />
              <span class="wrap-anywhere">{{ effortLabel(level) }}</span>
            </label>
          </div>
        </fieldset>
      </div>
    </PopoverContent>
  </Popover>
</template>
