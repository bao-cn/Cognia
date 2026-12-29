<script setup lang="ts">
import { resourceUrl } from '@/lib/api-base'
import type { AvatarImageProps } from "reka-ui"
import { AvatarImage } from "reka-ui"

const props = defineProps<AvatarImageProps>()
</script>

<template>
  <AvatarImage
    data-slot="avatar-image"
    v-bind="props"
    :src="resourceUrl(props.src)"
    class="aspect-square size-full"
  >
    <slot />
  </AvatarImage>
</template>
