import { defineStore } from 'pinia'
import { onScopeDispose, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import type { LinkInfo, MobileRequest, MobileResponse } from '../../electron/mobile-link'
import { chatApi } from '@/api/chat'
import { supportsAgent } from '@/api/desktop-agent'
import { useChatTasks, getMessageText, type ChatTask } from './chat-tasks'
import { useWorkspaces } from './workspaces'
import { useUserStore } from './user'
import { useLegalStore } from './legal'

interface Bridge {
  addresses(): Promise<{ name: string, address: string }[]>
  open(address: string, account: string, workspace: string): Promise<void>
  close(): Promise<void>
  approve(id: string): Promise<void>
  listen(status: (state?: LinkInfo) => void, request: (id: string, msg: MobileRequest) => Promise<MobileResponse>): () => void
}
export const mobileBridge = supportsAgent
  ? (window as Window & { electronAPI?: { mobile?: Bridge } }).electronAPI?.mobile : undefined

interface Entry { task: ChatTask, owned: boolean, title: string, started: number }
function mobileApproval(task: ChatTask) {
  const approval = task.approval
  if (approval && !approval.elevated && !approval.external && approval.details.length <= 16000) return approval
}
function summary(id: string, { task, owned, title, started }: Entry) {
  const last = task.messages.at(-1)!
  const approval = owned ? mobileApproval(task) : undefined
  const status = task.controller.signal.aborted ? 'stopped'
    : last.error || task.truncated ? 'failed' : task.done ? 'done' : task.approval ? 'approval' : 'running'
  const events = (last.timeline?.events ?? []).filter(e => e.kind === 'tool').slice(-8)
  // No raw tool results, reasoning, attachments or server/session credentials.
  return {
    id, title, owned, started, status, steps: last.progress?.steps ?? 0,
    phase: task.agent?.finalizing ? '正在生成结果' : task.queued.length ? '已收到补充要求' : '正在执行',
    events: events.map(e => ({ title: e.title || e.name, status: e.status })),
    result: owned ? (last.error || task.truncated || getMessageText(last)).slice(0, 12000) : '',
    approval: approval ? {
      id: approval.id, name: approval.name, reason: approval.reason, details: approval.details, paths: [...approval.paths],
    } : undefined,
  }
}

export const useMobile = defineStore('mobile', () => {
  const user = useUserStore()
  const legal = useLegalStore()
  const spaces = useWorkspaces()
  const tasks = useChatTasks()
  const current = ref<LinkInfo>()
  const open = ref(false)
  const entries = new Map<string, Entry>()
  const startedIds = new Set<string>()
  function workspace() {
    return spaces.visible.find(s => s.id === current.value?.workspace)
  }
  function allowed() {
    return user.isLoggedIn && user.hasPermission('chat:use') && !legal.requiresConsent &&
      spaces.account === current.value?.account && !!workspace()
  }
  function update(value?: LinkInfo) {
    if (current.value?.id !== value?.id) {
      entries.clear()
      startedIds.clear()
    }
    current.value = value
    if (value?.phase === 'pending') open.value = true
    if (value?.phase === 'active') toast.success('手机已连接，可在设置中断开')
  }
  // Track only non-temporary Agent runs in the desktop-approved workspace.
  watch(() => [current.value?.phase, ...tasks.running], () => {
    if (current.value?.phase !== 'active') return
    for (const task of tasks.running) {
      if (task.temporary || !task.agent || task.workspaceId !== current.value.workspace ||
          task.account !== current.value.account || [...entries.values()].some(e => e.task === task)) continue
      entries.set(crypto.randomUUID(), { task, owned: false, title: task.payload.messages.at(-1)?.content.slice(0, 100) || '电脑任务',
        started: task.agent.timeline.started })
    }
    for (const [key, item] of entries) {
      if (entries.size <= 24) break
      if (item.task.done) entries.delete(key)
    }
  })
  watch(allowed, ok => { if (!ok && current.value) void mobileBridge?.close() })
  watch(() => spaces.account, () => { open.value = false; void mobileBridge?.close() }, { flush: 'sync' })

  async function request(id: string, msg: MobileRequest): Promise<MobileResponse> {
    const valid = () => current.value?.id === id && current.value.phase === 'active' &&
      current.value.expires > Date.now() && allowed()
    if (!valid()) return { error: '连接已失效' }
    if (msg.action === 'state') return {
      workspace: workspace()!.name,
      tasks: [...entries.entries()].map(([key, entry]) => summary(key, entry)).sort((a, b) => b.started - a.started),
    }
    if (msg.action === 'start') {
      if (startedIds.has(msg.id)) return { id: msg.id }
      if (entries.has(msg.id) || startedIds.size >= 200) return { error: '请重新连接电脑' }
      if ([...entries.values()].filter(e => e.owned && !e.task.done).length >= 3)
        return { error: '已有三个手机任务在运行，请等待完成' }
      const models = await chatApi.models()
      const model = models.find(m => String(m.id) === localStorage.getItem('cognia:chat-model')) ?? models[0]
      if (!model) return { error: '请先在电脑端配置可用模型' }
      if (!valid()) return { error: '连接已失效' }
      const task = tasks.start([
        { id: 'user-' + msg.id, role: 'user', parts: [{ type: 'text', text: msg.text }] },
        { id: 'assistant-' + msg.id, role: 'assistant', parts: [] },
      ], { messages: [{ role: 'user', content: msg.text }], modelId: model.id, workspaceId: current.value!.workspace }, true, 'ask')
      task.title = msg.text.slice(0, 80)
      startedIds.add(msg.id)
      entries.set(msg.id, { task, owned: true, title: task.title, started: Date.now() })
      toast.info('手机已下发任务', { description: task.title })
      return { id: msg.id }
    }
    const entry = entries.get(msg.id)
    if (!entry?.owned || entry.task.done || entry.task.controller.signal.aborted) return { error: '任务不可操作' }
    const task = entry.task
    if (msg.action === 'stop') tasks.stop(task)
    else if (msg.action === 'guide') {
      if (!task.agent || task.agent.finalizing || task.queued.length >= 5) return { error: '当前阶段无法补充要求' }
      task.queued.push(msg.text)
    } else {
      if (mobileApproval(task)?.id !== msg.approval)
        return { error: '审批已处理或需要在电脑上确认' }
      tasks.decide(task, msg.allow)
    }
    return {}
  }
  const remove = mobileBridge?.listen(update, request)
  onScopeDispose(() => { remove?.(); void mobileBridge?.close() })
  return { current, open }
})
