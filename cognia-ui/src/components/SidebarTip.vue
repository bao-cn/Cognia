<script setup lang="ts">
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

defineProps<{ text: string }>()
</script>

<template>
  <Tooltip :delay-duration="350" disable-hoverable-content>
    <TooltipTrigger as-child><slot /></TooltipTrigger>
    <TooltipContent data-sidebar-tip side="top" :side-offset="6" class="pointer-events-none max-w-xs break-words">{{ text }}</TooltipContent>
  </Tooltip>
</template>

<style>
/* Reka positions a wrapper around the portal. Keep adjacent controls reachable even during exit. */
[data-reka-popper-content-wrapper]:has(> [data-sidebar-tip]) {
  pointer-events: none;
}
</style>
