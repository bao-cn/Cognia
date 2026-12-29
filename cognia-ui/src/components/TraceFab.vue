<script setup lang="ts">
import { computed } from 'vue'
import { IconActivity } from '@tabler/icons-vue'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useDebugStore } from '@/stores/debug'
import { useUserStore } from '@/stores/user'

const debugStore = useDebugStore()
const userStore = useUserStore()

const visible = computed(() => debugStore.isActive && userStore.isAdmin)
</script>

<template>
  <TooltipProvider v-if="visible" :delay-duration="200">
    <Tooltip>
      <TooltipTrigger as-child>
        <Button
          type="button"
          variant="ghost" size="icon" class="relative size-8 shrink-0"
          aria-label="打开开发链路"
          @click="debugStore.toggleDrawer()"
        >
          <span class="absolute right-1 top-1 flex size-1.5">
            <span class="absolute inline-flex size-full animate-ping rounded-full bg-emerald-300 opacity-70"></span>
            <span class="relative inline-flex size-1.5 rounded-full bg-emerald-300"></span>
          </span>
          <IconActivity class="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" class="text-xs">
        查看 {{ debugStore.hardcodedUsername }} 的全部对话链路记录
      </TooltipContent>
    </Tooltip>
  </TooltipProvider>
</template>
