<script setup lang="ts">
import { computed } from 'vue'
import type { CitationSource } from '@/api/chat'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'

const props = defineProps<{ source: CitationSource }>()
const link = computed(() => {
  try {
    const url = new URL(props.source.url || '')
    if (['http:', 'https:'].includes(url.protocol)) return url
  } catch { /* Render an inert label for malformed URLs. */ }
  return undefined
})
const host = computed(() => link.value?.hostname.replace(/^www\./, '') || props.source.title || '网页')
</script>

<template>
  <HoverCard :open-delay="10" :close-delay="100">
    <HoverCardTrigger as-child>
      <a :href="link?.href" target="_blank" rel="noopener noreferrer" data-i18n-skip
        class="mx-0.5 inline-flex max-w-44 items-center rounded-full bg-muted px-1.5 py-0.5 align-middle text-xs font-medium text-muted-foreground no-underline hover:text-foreground focus-visible:ring-2">
        <span class="truncate">{{ host }}</span>
      </a>
    </HoverCardTrigger>
    <HoverCardContent data-i18n-skip class="flex w-72 flex-col gap-1">
      <span class="text-xs text-muted-foreground">{{ host }}</span>
      <span class="line-clamp-2 text-sm font-medium">{{ source.title || host }}</span>
      <p v-if="source.snippet" class="line-clamp-4 text-xs text-muted-foreground">{{ source.snippet }}</p>
    </HoverCardContent>
  </HoverCard>
</template>
