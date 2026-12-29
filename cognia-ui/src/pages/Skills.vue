<script setup lang="ts">
import SkillLibrary from '@/components/SkillLibrary.vue'
import { supportsAgent } from '@/api/desktop-agent'
defineProps<{ discover: boolean }>()
</script>

<template>
  <SkillLibrary :discover="discover" />
  <p v-if="supportsAgent && !discover" class="text-xs leading-5 text-muted-foreground">
    本机技能从 <code>~/.cognia/skills/技能名/SKILL.md</code> 或该目录下的 Markdown 文件读取。
    使用时，所选技能的指令会随消息发给服务器和模型。
  </p>
</template>
