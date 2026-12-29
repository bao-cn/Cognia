<script setup lang="ts">
import { ShieldQuestionIcon } from '@lucide/vue'
import type { ApprovalRequest } from '../../electron/policy'
import { toolLabel } from './agent-steps'
import {
  Confirmation, ConfirmationAction, ConfirmationActions, ConfirmationRequest, ConfirmationTitle,
} from '@/components/ai-elements/confirmation'

defineProps<{ request: ApprovalRequest }>()
defineEmits<{ decide: [allow: boolean] }>()
</script>

<template>
  <Confirmation :approval="{ id: request.id }" state="approval-requested"
    aria-label="操作审批" class="mb-2 rounded-xl bg-card shadow-sm">
    <ConfirmationRequest>
      <ConfirmationTitle class="flex items-center gap-2 font-medium text-foreground">
        <ShieldQuestionIcon class="size-4" :class="{ 'text-amber-600': request.elevated }" />
        {{ request.elevated ? '允许以管理员身份执行命令吗？' : '允许' + toolLabel(request.name) + '吗？' }}
      </ConfirmationTitle>
      <p class="text-xs text-muted-foreground">{{ request.reason }}工具结果会发送给模型。</p>
      <div class="max-h-[min(26vh,13rem)] overflow-y-auto rounded-lg bg-muted/60 p-2 text-xs" data-i18n-skip>
        <p v-for="(path, i) in request.paths" :key="i" class="mb-1 break-all font-mono font-medium">{{ path }}</p>
        <pre class="whitespace-pre-wrap break-all">{{ request.details }}</pre>
      </div>
      <ConfirmationActions>
        <ConfirmationAction variant="outline" @click="$emit('decide', false)">拒绝</ConfirmationAction>
        <ConfirmationAction :variant="request.elevated ? 'destructive' : 'default'" @click="$emit('decide', true)">
          {{ request.elevated ? '继续系统授权' : '仅允许本次' }}
        </ConfirmationAction>
      </ConfirmationActions>
    </ConfirmationRequest>
  </Confirmation>
</template>
