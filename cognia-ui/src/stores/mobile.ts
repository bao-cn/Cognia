import { defineStore } from 'pinia'
import { onScopeDispose, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import type { LinkInfo, MobileRequest, MobileResponse } from '../../electron/mobile-link'
import { chatApi, type WorkspacePreview } from '@/api/chat'
import { MobileFiles, citations, changes } from './mobile-files'
import { useAgentPermissions } from './agent-permissions'
import { restrictMode } from '../../electron/policy'
import { defaultEffort, effortLevels } from '@/lib/model-effort'
import { useChatStore } from './chat'
import { chatChannels } from '@/lib/chat-channels'
import { skillApi } from '@/api/skills'
import { supportsAgent, localSkills } from '@/api/desktop-agent'
import { useChatTasks, getMessageText, restoreMessages, type ChatTask } from './chat-tasks'
import { useWorkspaces } from './workspaces'
import { useUserStore } from './user'
import { useLegalStore } from './legal'

interface Bridge {
  resume(account: string): Promise<void>
  addresses(): Promise<{ name: string, address: string }[]>
  open(account: string): Promise<void>
  push(id: string, data: string): void
  file(account: string, id: string): Promise<Uint8Array>
  close(): Promise<void>
  approve(id: string): Promise<void>
  listen(status: (state?: LinkInfo) => void, request: (id: string, msg: MobileRequest) => Promise<MobileResponse>): () => void
}
export const mobileBridge = supportsAgent
  ? (window as Window & { electronAPI?: { mobile?: Bridge } }).electronAPI?.mobile : undefined

async function options() {
  const [channels, local, remote] = await Promise.all([
    chatChannels().catch(() => []), localSkills().catch(() => []), skillApi.list().catch(() => []),
  ])
  return { channels: channels.filter(c => c.embeddingReady), skills: [...local, ...remote].filter(s => s.enabled) }
}

interface Entry {
  task: ChatTask
  owned: boolean
  title: string
  started: number
  pinned?: boolean
  historyLength?: number
  prior?: Awaited<ReturnType<MobileFiles['history']>>
  sent?: ReturnType<MobileFiles['sent']>
}
function mobileApproval(task: ChatTask) {
  const approval = task.approval
  if (approval && !approval.elevated && !approval.external && approval.details.length <= 16000) return approval
}
// Limit selected history separately. Transfer file capabilities, never local paths or raw tool data.
function recentText(messages: { role: string, content: string, files?: unknown[], changes?: string[], citations?: unknown[], messageId?: string, context?: unknown }[]) {
  const result = []
  let remaining = 48000
  let metadata = 100000
  for (const { role, content, files, citations, messageId, context, changes } of messages.slice(-60).reverse()) {
    if (!remaining) break
    if ((!content && !files?.length) || (role !== 'user' && role !== 'assistant')) continue
    const text = (content ?? '').slice(-remaining)
    const extra = { files, citations, changes }
    metadata -= JSON.stringify(extra).length
    result.push({ role, text, ...(metadata >= 0 ? extra : {}), messageId, context })
    remaining -= text.length
  }
  return result.reverse()
}

function summary(id: string, { task, owned, title, started, pinned, historyLength, prior, sent }: Entry, workspace: string, focus: boolean, read: boolean, media: MobileFiles) {
  const last = task.messages.at(-1)!
  const approval = owned ? mobileApproval(task) : undefined
  const status = task.controller.signal.aborted ? 'stopped'
    : last.error || task.truncated ? 'failed' : task.done ? 'done' : task.approval ? 'approval' : 'running'
  const events = (last.timeline?.events ?? []).filter(e => e.kind === 'tool').slice(-8)
  // No raw tool results, reasoning, attachments or server/session credentials.
  return {
    id, title, pinned, owned, started, status, workspace, workspaceId: task.workspaceId, steps: last.progress?.steps ?? 0,
    conversationId: read ? task.id : undefined,
    mode: task.mode, context: last.metrics?.context && { ...last.metrics.context }, messageId: last.serverId,
    changes: focus && (owned || read) ? changes(last.timeline?.events) : undefined,
    citations: focus && (owned || read) ? citations(last.citations) : undefined,
    files: focus && (owned || read) ? media.outputs(task.workspaceId, last.downloads) : undefined,
    messages: focus && (owned || read) ? recentText([
      ...prior ?? [],
      ...task.messages.slice(historyLength ?? 0, -1).map(m => ({
        role: m.role, content: getMessageText(m), messageId: m.serverId, citations: citations(m.citations),
        files: m.id === 'user-' + id ? sent : media.outputs(task.workspaceId, m.downloads),
      })),
    ]) : undefined,
    queued: focus && owned ? [...task.queued] : undefined,
    phase: task.agent?.finalizing ? '正在生成结果' : task.queued.length ? '已收到补充要求' : '正在执行',
    events: events.map(e => ({ title: e.title || e.name, status: e.status })),
    result: owned || (focus && read) ? (last.error || task.truncated || getMessageText(last)).slice(0, focus ? 48000 : 2000) : '',
    approval: approval ? {
      id: approval.id, name: approval.name, reason: approval.reason, details: approval.details, paths: [...approval.paths],
    } : undefined,
  }
}

export const useMobile = defineStore('mobile', () => {
  const user = useUserStore()
  const chat = useChatStore()
  let previews: WorkspacePreview[] = []
  const canRead = () => user.hasPermission('chat:read')
  const legal = useLegalStore()
  const spaces = useWorkspaces()
  const tasks = useChatTasks()
  const permissions = useAgentPermissions()
  const focus = ref<string>()
  const files = () => new MobileFiles(id => mobileBridge!.file(spaces.account, id))
  let media = files()
  let models: Awaited<ReturnType<typeof chatApi.models>> = []
  let webSearch = false
  const current = ref<LinkInfo>()
  const open = ref(false)
  const entries = new Map<string, Entry>()
  const startedIds = new Set<string>()
  function workspace(id: string) {
    return spaces.visible.find(s => s.id === id)
  }
  function activeWorkspace() {
    return workspace(spaces.space?.id ?? 'default') ?? workspace('default')
  }
  function allowed() {
    return user.isLoggedIn && user.hasPermission('chat:use') && !legal.requiresConsent &&
      spaces.account === current.value?.account && !!activeWorkspace()
  }
  function update(value?: LinkInfo) {
    if (current.value?.id !== value?.id) {
      focus.value = undefined
      media = files()
      models = []
      webSearch = false
      entries.clear()
      startedIds.clear()
    }
    const approved = current.value?.phase === 'pending'
    current.value = value
    if (value?.phase === 'pending') open.value = true
    if (approved && value?.phase === 'active') toast.success('手机已连接，可在用户菜单中断开')
  }
  watch(() => current.value?.phase, async phase => {
    if (phase !== 'active') return
    const id = current.value?.id
    const [list, caps] = await Promise.all([chatApi.models().catch(() => []), chatApi.capabilities().catch(() => undefined)])
    if (current.value?.id !== id) return
    models = list
    webSearch = !!caps?.webSearchAvailable
  })

  // Stream only the selected task. The periodic state sync repairs missed events.
  watch(() => {
    const id = focus.value
    const entry = id && entries.get(id)
    if (!id || !entry || !allowed() || !workspace(entry.task.workspaceId) || (!entry.owned && !canRead())) return
    const last = entry.task.messages.at(-1)!
    return JSON.stringify({ id, result: getMessageText(last).slice(0, 48000),
      citations: citations(last.citations), steps: last.progress?.steps, context: last.metrics?.context })
  }, data => {
    const id = current.value?.id
    if (!id || !data || current.value?.phase !== 'active') return
    mobileBridge?.push(id, data)
  })
  watch(() => [current.value?.id, current.value?.phase, chat.revision, canRead()], async (_, __, cleanup) => {
    if (current.value?.phase !== 'active' || !canRead()) { previews = []; return }
    let stale = false
    cleanup(() => { stale = true })
    const items = await chatApi.workspacePreviews().catch(() => [])
    if (!stale) previews = items
  })
  // A link follows visible workspaces of the approved account, never temporary runs.
  watch(() => [current.value?.phase, ...spaces.visible.map(s => s.id), ...tasks.running], () => {
    if (current.value?.phase !== 'active') return
    for (const [key, entry] of entries) {
      if (!workspace(entry.task.workspaceId)) entries.delete(key)
    }
    for (const task of tasks.running) {
      if (task.temporary || !workspace(task.workspaceId) ||
          task.account !== current.value.account || [...entries.values()].some(e => e.task === task)) continue
      entries.set(crypto.randomUUID(), { task, owned: false, title: task.payload.messages.at(-1)?.content.slice(0, 100) || '电脑任务',
        started: task.agent?.timeline.started ?? Date.now() })
    }
    for (const [key, item] of entries) {
      if (entries.size <= 24) break
      if (item.task.done) entries.delete(key)
    }
  })
  watch(allowed, ok => { if (!ok && current.value) void mobileBridge?.close() })
  watch(() => spaces.account, (_, previous) => {
    open.value = false
    if (previous) void mobileBridge?.close()
  }, { flush: 'sync' })

  async function request(id: string, msg: MobileRequest): Promise<MobileResponse> {
    const valid = () => current.value?.id === id && current.value.phase === 'active' &&
      current.value.expires > Date.now() && allowed()
    if (!valid()) return { error: '连接已失效' }
    if (msg.action === 'state') {
      focus.value = msg.focus
      const active = activeWorkspace()!
      return {
        ceiling: permissions.ceiling, webSearch, defaultModel: localStorage.getItem('cognia:chat-model'),
        models: models.map(m => ({ id:String(m.id), name:m.name, vision:m.supportsVision, tools:m.supportsTools,
          levels:m.thinking ? effortLevels(m) : [], effort:defaultEffort(m) })),
        workspace: active.name, workspaceId: active.id, canRead: canRead(),
        conversations: canRead() ? previews.filter(item => workspace(item.workspaceId))
          .map(({ id, title, workspaceId, more, pinned }) => ({ id, title, workspaceId, more, pinned })) : [],
        workspaces: spaces.visible.map(({ id, name }) => ({ id, name })),
        tasks: [...entries.entries()].flatMap(([key, entry]) => {
          const space = workspace(entry.task.workspaceId)
          return space ? [summary(key, entry, space.name, msg.focus === key, canRead(), media)] : []
        }).sort((a, b) => b.started - a.started),
      }
    }
    if (msg.action === 'options') {
      const { channels, skills } = await options()
      return valid() ? {
        channels: channels.map(c => ({ id: c.id, name: c.ownerLabel + ' / ' + c.name })),
        skills: skills.map(s => ({ id: String(s.id), name: s.name })),
      } : { error: '连接已断开' }
    }
    if (msg.action === 'upload') return media.upload(msg)
    if (msg.action === 'file') return media.chunk(msg.id, msg.offset, sid => valid() && !!workspace(sid))
    if (msg.action === 'feedback') {
      if (!canRead()) return { error:'无法访问此对话' }
      await chatApi.submitFeedback(msg.id, msg.value)
      return {}
    }
    if (msg.action === 'library') {
      if (!canRead()) return { error:'缺少对话读取权限' }
      const page = await chatApi.conversations(msg.archived, msg.offset)
      if (!valid() || !canRead()) return { error:'连接失效' }
      return { more: page.length === 30, conversations:page.filter(c => !!workspace(c.workspaceId ?? 'default'))
        .map(({id, workspaceId, title, pinned, updateTime}) => ({id, workspaceId:workspaceId ?? 'default', title, pinned, updateTime, archived:msg.archived})) }
    }
    if (msg.action === 'pin' || msg.action === 'archive' || msg.action === 'rename') {
      if (!canRead() || !workspace(msg.workspaceId)) return { error:'无法访问此工作空间' }
      const detail = await chatApi.conversation(msg.conversationId)
      if (!valid() || !canRead() || detail.workspaceId !== msg.workspaceId || !workspace(msg.workspaceId)) return {error:'对话已移动'}
      if (msg.action === 'archive' && tasks.find(detail.id)) return { error: '请在任务结束后归档' }
      if (msg.action === 'pin') await chatApi.pinConversation(detail.id, msg.value)
      else if (msg.action === 'rename') await chatApi.renameConversation(detail.id, msg.title!)
      else await chatApi.archiveConversation(detail.id, msg.value)
      if (!valid()) return { error: '连接已断开' }
      for (const [key, entry] of entries) {
        if (entry.task.id !== detail.id) continue
        if (msg.action === 'rename') entry.title = msg.title!
        else if (msg.action === 'pin') entry.pinned = msg.value
        else if (msg.value) entries.delete(key)
      }
      if (msg.action === 'archive' && msg.value) {
        previews = previews.filter(c => c.id !== detail.id)
        media.forget(msg.workspaceId)
      }
      await chat.loadConversations()
      return {}
    }
    if (msg.action === 'list') {
      if (!canRead() || !workspace(msg.workspaceId)) return { error: '无法访问此工作空间' }
      const page = await chatApi.conversations(false, msg.offset, msg.workspaceId)
      if (!valid() || !canRead() || !workspace(msg.workspaceId)) return { error: '工作空间已不可用' }
      return { more: page.length === 30, conversations: page
        .filter(c => !c.archived && c.workspaceId === msg.workspaceId)
        .map(({ id, title, workspaceId }) => ({ id, title, workspaceId })) }
    }
    if (msg.action === 'history' || msg.action === 'start') {
      if (msg.action === 'start' && startedIds.has(msg.id)) return { id: msg.id }
      const workspaceId = msg.workspaceId ?? activeWorkspace()!.id
      if (!workspace(workspaceId)) return { error: '工作空间已归档或不可用' }
      const conversationId = msg.conversationId
      const conversation = conversationId && canRead() ? await chatApi.conversation(conversationId) : undefined
      const available = () => valid() && !!workspace(workspaceId) && (!conversationId || (canRead() &&
        conversation?.id === conversationId && !conversation.archived && conversation.workspaceId === workspaceId))
      if (!available()) return { error: '此对话已移动、归档或无法访问' }
      const history = conversation?.messages ?? []
      if (msg.action === 'history') {
        const rich = await media.history(spaces.account, msg.conversationId, workspaceId, history)
        return available() ? { messages: recentText(rich), pinned: conversation?.pinned } : {error:'对话已不可用'}
      }
      if (entries.has(msg.id) || startedIds.size >= 200) return { error: '请重新连接电脑' }
      if ([...entries.values()].filter(e => e.owned && !e.task.done).length >= 3)
        return { error: '已有三个手机任务在运行，请等待完成' }
      models = await chatApi.models()
      const model = models.find(m => String(m.id) === (msg.model ?? localStorage.getItem('cognia:chat-model'))) ?? (msg.model ? undefined : models[0])
      if (!model) return { error: '请先在电脑端配置可用模型' }
      if (!available()) return { error: '连接或工作空间已失效' }
      if (msg.effort && (!model.thinking || !effortLevels(model).includes(msg.effort))) return {error:'当前模型不支持该推理强度'}
      const selection = msg.channels?.length || msg.skills?.length ? await options() : undefined
      if (msg.channels?.some(id => !selection?.channels.some(c => c.id === id))) return { error: '所选频道已不可用' }
      let prefix = ''
      const skillRefs = []
      for (const id of new Set(msg.skills)) {
        const skill = selection?.skills.find(s => String(s.id) === id)
        if (!skill) return { error: '所选技能已不可用' }
        skillRefs.push({ id, name: skill.name, start: prefix.length,
          localInstructions: id.startsWith('local-') ? skill.instructions : undefined })
        prefix += '/' + skill.name + ' '
      }
      const prompt = prefix + msg.text
      const prior = conversationId ? await media.history(spaces.account, conversationId, workspaceId, history) : []
      const uploads = await media.attachments(msg.files ?? [], conversationId, available)
      if (!available()) return {error:'连接失效'}
      if (conversationId && tasks.find(conversationId)) return { error: '此对话仍在执行，请稍后跟进' }
      const context = conversation ? restoreMessages(conversation, spaces.downloads) : []
      const task = tasks.start([
        ...context,
        { id: 'user-' + msg.id, role: 'user',
          attachments:uploads.map(a => ({name:a.name, kind:a.kind, url:a.url || a.dataUrl})), parts: [{ type: 'text', text: prompt }] },
        { id: 'assistant-' + msg.id, role: 'assistant', parts: [] },
      ], {
        messages: [...history.filter(m => m.content?.trim()).map(({ role, content }) => ({ role, content })),
          { role: 'user', content: prompt }],
        attachments: uploads.map(a => a.kind === 'IMAGE'
          ? { type:'IMAGE', name:a.name, mimeType:a.mimeType, dataUrl:a.dataUrl, url:a.url, key:a.key }
          : { type:'TEXT', name:a.name, mimeType:a.mimeType, text:a.text }),
        modelId: model.id, workspaceId, conversationId, channelIds: msg.channels ?? conversation?.channelIds?.map(String),
        skillRefs: skillRefs.length ? skillRefs : undefined,
        thinking: model.thinking || undefined, effort: model.thinking ? msg.effort || defaultEffort(model) : undefined,
        webSearch: msg.webSearch && webSearch,
      }, workspaceId !== 'default' || msg.research !== false, restrictMode(msg.mode ?? 'ask', permissions.ceiling))
      const sent = media.sent(workspaceId, msg.files ?? [])
      task.title = conversation?.title || msg.text.slice(0, 80)
      startedIds.add(msg.id)
      entries.set(msg.id, { task, historyLength: context.length, prior, sent, pinned: conversation?.pinned, owned: true, title: task.title, started: Date.now() })
      toast.info('手机已下发任务', { description: task.title })
      return { id: msg.id }
    }
    if (!('id' in msg)) return { error: '未知操作' }
    const entry = entries.get(msg.id)
    if (!entry?.owned || !workspace(entry.task.workspaceId) || entry.task.done || entry.task.controller.signal.aborted) return { error: '任务不可操作' }
    const task = entry.task
    if (msg.action === 'mode') task.mode = restrictMode(msg.mode, permissions.ceiling)
    else if (msg.action === 'stop') tasks.stop(task)
    else if (msg.action === 'guide') {
      if (!task.agent || task.queued.length >= 5) return { error: '当前阶段无法补充要求' }
      task.queued.push(msg.text)
    } else if (msg.action === 'decide') {
      if (mobileApproval(task)?.id !== msg.approval)
        return { error: '审批已处理或需要在电脑上确认' }
      tasks.decide(task, msg.allow)
    }
    return {}
  }
  // Vue proxies in nested message metrics cannot cross the preload bridge.
  const remove = mobileBridge?.listen(update, async (id, msg) => JSON.parse(JSON.stringify(await request(id, msg))))
  // Only resume after identity, consent and workspace checks are ready. Keep the
  // renderer link alive during relay outages so running tasks keep their IDs.
  watch(() => user.isLoggedIn && user.hasPermission('chat:use') && !legal.requiresConsent &&
    !!activeWorkspace() && spaces.account, (account, _, cleanup) => {
    if (!account || !mobileBridge) return
    let stopped = false, pending = false
    let timer: ReturnType<typeof setTimeout>
    const resume = async () => {
      if (pending || stopped) return
      pending = true
      try { await mobileBridge.resume(account) }
      catch { if (!stopped) timer = setTimeout(resume, 5000) }
      finally { pending = false }
    }
    const unwatch = watch(() => current.value?.reconnecting, retry => {
      if (retry) void resume()
    })
    cleanup(() => { stopped = true; clearTimeout(timer); unwatch() })
    void resume()
  }, { immediate: true })
  onScopeDispose(() => { remove?.() })
  return { current, open }
})
