import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { useUserStore } from './user'
import { http } from '@/api/http'
import { API_BASE } from '@/lib/api-base'
import { supportsAgent } from '@/api/desktop-agent'
import { approvalModes, restrictMode, type ApprovalMode, type DesktopPolicy } from '../../electron/policy'

export const modes = [
  { value: 'ask', label: '请求批准', hint: '写入文件、越界访问、执行命令和联网前询问' },
  { value: 'auto', label: '帮我批准', hint: '自动允许工作区内新建或另存 Office 文件、建目录和低风险搜索' },
  { value: 'full', label: '完全访问权限', hint: '自动允许已开放的操作，管理员命令仍需授权' },
] as const

export const useAgentPermissions = defineStore('agent-permissions', () => {
  const user = useUserStore()
  const key = computed(() => user.profile?.id ? 'cognia:permissions:' + API_BASE + ':' + user.profile.id : '')
  const ceiling = ref<ApprovalMode>('ask')
  const preferred = ref<ApprovalMode>('ask')
  const defaultMode = computed(() => restrictMode(preferred.value, ceiling.value))
  function save(value: ApprovalMode) {
    if (!key.value) return
    preferred.value = restrictMode(value, ceiling.value)
    localStorage.setItem(key.value, preferred.value)
  }
  async function refresh() {
    const account = key.value
    if (!supportsAgent || !account) return
    try {
      const policy = await http.get<DesktopPolicy>('/chat/tools/desktop')
      if (key.value === account) ceiling.value = restrictMode('full', policy.agent?.permissionCeiling)
    } catch {
      if (key.value === account) ceiling.value = 'ask'
    }
  }
  if (supportsAgent) watch(key, value => {
    ceiling.value = 'ask'
    const saved = value && localStorage.getItem(value) as ApprovalMode
    preferred.value = saved && approvalModes.includes(saved) ? saved : 'ask'
    void refresh()
  }, { immediate: true })
  return { ceiling, defaultMode, save, refresh }
})
