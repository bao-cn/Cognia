<script setup lang="ts">
import { IconChevronRight } from '@tabler/icons-vue'
defineProps<{ label: string, description: string, link?: boolean, danger?: boolean }>()
</script>

<template>
  <component :is="link ? 'button' : 'div'" :type="link ? 'button' : undefined"
    class="flex w-full items-center justify-between gap-3 rounded-2xl bg-muted p-3 text-left"
    :class="link && 'cursor-pointer transition-colors hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring'">
    <span class="min-w-0">
      <span class="block text-sm font-medium" :class="danger && 'text-destructive'">{{ label }}</span>
      <span class="mt-1 block text-xs break-words text-muted-foreground">{{ description }}</span>
    </span>
    <IconChevronRight v-if="link" class="size-4 shrink-0 text-muted-foreground" />
    <slot v-else />
  </component>
</template>
