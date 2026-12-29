<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { IconBolt, IconPlug, IconCompass, IconHash, IconUserCircle, IconArrowUpRight } from '@tabler/icons-vue'
import { useUserStore } from '@/stores/user'
import PluginLibrary from '@/components/PluginLibrary.vue'
import Discover from './Discover.vue'
import MyChannels from './MyChannels.vue'
import Skills from './Skills.vue'

const route = useRoute()
const user = useUserStore()
const discover = computed(() => route.name === 'Discover')
const canUseSkills = computed(() => user.hasPermission('chat:use'))
const plugins = computed(() => discover.value && route.query.tab === 'plugins')
const skills = computed(() => canUseSkills.value && (route.name === 'Skills' || route.query.tab === 'skills'))
</script>

<template>
  <div class="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 md:p-7">
    <header class="relative isolate overflow-hidden rounded-2xl border bg-linear-to-br from-muted/20 via-card p-5 md:p-7"
      :class="discover ? 'to-teal-500/15' : 'to-indigo-500/15'">
      <svg aria-hidden="true" class="pointer-events-none absolute -right-3 -top-8 -z-10 hidden h-56 sm:block"
        :class="discover ? 'text-teal-600/35' : 'text-indigo-500/40'" viewBox="0 0 340 220" fill="none" stroke="currentColor">
        <g transform="translate(212 110) rotate(-24)">
          <ellipse v-for="i in 8" :key="i" :rx="42+i*14" :ry="18+i*7" :transform="'rotate('+i*5+')'" />
          <circle cx="115" cy="53" r="5" fill="currentColor" /><circle cx="-100" cy="-58" r="8" fill="currentColor" />
        </g>
      </svg>
      <h1 class="flex items-center gap-2 text-2xl font-semibold tracking-tight">
        <IconCompass v-if="discover" class="text-teal-600" /><IconUserCircle v-else class="text-indigo-500" />
        {{ discover ? '发现广场' : '个人空间' }}
      </h1>
      <p class="mt-2 text-sm text-muted-foreground">{{ discover ? '订阅公开频道、添加技能，或用插件连接外部服务。' : '管理你创建、团队共享和已订阅的内容。' }}</p>
      <RouterLink :to="discover ? (skills ? '/skills' : '/channels') : (skills ? '/discover?tab=skills' : '/discover')"
        class="mt-4 inline-flex items-center gap-1 text-xs font-medium hover:underline">
        {{ discover ? '前往个人空间' : '去发现广场' }}<IconArrowUpRight class="size-4" />
      </RouterLink>
    </header>
    <nav class="flex gap-6 border-b text-sm font-medium text-muted-foreground" aria-label="内容类型">
      <RouterLink :to="discover ? '/discover' : '/channels'" class="inline-flex items-center gap-2 border-b-2 pb-3 hover:text-foreground"
        :class="!skills && !plugins ? 'border-foreground text-foreground' : 'border-transparent'" :aria-current="!skills && !plugins ? 'page' : undefined">
        <IconHash class="size-4" />{{ discover ? '频道' : '我的频道' }}
      </RouterLink>
      <RouterLink v-if="canUseSkills" :to="discover ? '/discover?tab=skills' : '/skills'"
        class="inline-flex items-center gap-2 border-b-2 pb-3 hover:text-foreground"
        :class="skills ? 'border-foreground text-foreground' : 'border-transparent'" :aria-current="skills ? 'page' : undefined">
        <IconBolt class="size-4" />{{ discover ? '技能' : '我的技能' }}
      </RouterLink>
      <RouterLink v-if="discover" to="/discover?tab=plugins" class="inline-flex items-center gap-2 border-b-2 pb-3 hover:text-foreground"
        :class="plugins ? 'border-foreground text-foreground' : 'border-transparent'" :aria-current="plugins ? 'page' : undefined">
        <IconPlug class="size-4" />插件
      </RouterLink>
    </nav>
    <PluginLibrary v-if="plugins" />
    <Skills v-else-if="skills" :key="String(discover)" :discover="discover" />
    <Discover v-else-if="discover" />
    <MyChannels v-else />
  </div>
</template>
