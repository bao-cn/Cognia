<script setup lang="ts" generic="T extends string">
import { CheckIcon, ChevronDownIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

defineProps<{
  label: string
  modelValue: T
  options: { value: T, label: string }[]
}>()
defineEmits<{ 'update:modelValue': [value: T] }>()
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button type="button" size="sm" variant="ghost" class="gap-1.5 rounded-full px-2.5" :aria-label="label">
        {{ options.find(option => option.value === modelValue)?.label }}
        <ChevronDownIcon class="size-3.5" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent class="w-52 rounded-xl" side="bottom" align="end">
      <DropdownMenuItem v-for="option in options" :key="option.value" class="gap-3 rounded-lg px-3 py-2"
        @select="$emit('update:modelValue', option.value)">
        <span class="flex-1 font-medium">{{ option.label }}</span>
        <CheckIcon v-if="option.value === modelValue" />
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
