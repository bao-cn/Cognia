<script setup lang="ts">
import { Markdown } from '@comark/vue'
import { computed, provide } from 'vue'
import MarkdownCodeBlock from './MarkdownCodeBlock.vue'
import MarkdownImage from './MarkdownImage.vue'
import MarkdownLink from './MarkdownLink.vue'
import { cjkFriendlyPlugin } from '@/lib/markdown-plugins'

const props = defineProps<{
  text: string
  streaming?: boolean
}>()

const openFence = computed(() => {
  if (!props.streaming)
    return null

  const lines = props.text.trim().split('\n')
  const fences = lines.flatMap((line, index) =>
    line.startsWith('```') ? [index] : [],
  )

  return fences.length % 2
    ? lines.slice(fences.at(-1)! + 1).join('\n')
    : null
})

provide('markdown-open-fence', openFence)
</script>

<template>
  <div class="stream-fade" data-i18n-skip>
    <Suspense>
      <Markdown
        class="typeset typeset-docs"
        :value="text"
        :components="{ pre: MarkdownCodeBlock, a: MarkdownLink, img: MarkdownImage }"
        :plugins="[cjkFriendlyPlugin]"
        :streaming="streaming"
      />
    </Suspense>
  </div>
</template>
