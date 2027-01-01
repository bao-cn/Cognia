import { defineStore } from 'pinia'
import { computed, onScopeDispose, reactive, shallowReactive, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { chatApi, type ChatStreamPayload, type CitationSource } from '@/api/chat'
import { agentStream, notifyAgent, onOpenTask, type AgentTurn, type Download } from '@/api/desktop-agent'
import { finishStep, type AgentStep, type ToolStep } from '@/components/agent-steps'
import { readableError, restoreSteps, restoreTimeline } from '@/lib/agent-history'
import { plainDraft, type ComposerDraft } from '@/lib/inline-skills'
import type { Timeline } from '@/lib/trace-timeline'
import type { ChatConversation, ChatConversationDetail, ChatMessageMetrics } from '@/types/api'
import type { AgentProgress } from '../../electron/agent'
import { restrictMode, type ApprovalMode, type ApprovalRequest } from '../../electron/policy'
import { useAgentPermissions } from './agent-permissions'
import { useChatStore } from './chat'
import { useDebugStore } from './debug'
import { useWorkspaces } from './workspaces'

export type ChatPart = AgentStep | { type: 'text', text: string }

export interface ChatMessage {
  id: string
  serverId?: string
  error?: string
  downloads?: Download[]
  metrics?: ChatMessageMetrics
  progress?: AgentProgress
  timeline?: Timeline
  role: 'user' | 'assistant'
  parts: ChatPart[]
  attachments?: { name: string, kind: string, url?: string }[]
  citations?: CitationSource[]
  revealIndex?: number
  favorited?: boolean
  feedback?: 'LIKE' | 'DISLIKE' | null
  traceId?: string
}

// Restored messages keep the same IDs and rich metadata when a phone resumes a desktop chat.
export function restoreMessages(detail: ChatConversationDetail, downloads: Map<string, Download[]>): ChatMessage[] {
  return detail.messages.map((message, index) => ({
    // Scope ids to the conversation so Vue and the message scroller never
    // reuse DOM/component instances from the previously opened chat.
    id: `${detail.id}-${message.role}-${index}`,
    serverId: message.id,
    metrics: message.metrics,
    timeline: message.metrics?.execution
      ? restoreTimeline(message.metrics.execution, detail.messages[index - 1]?.content || '研究任务') : undefined,
    downloads: message.id ? downloads.get(String(message.id)) : undefined,
    favorited: message.favorited,
    feedback: message.feedback ?? null,
    role: message.role,
    parts: message.role === 'assistant'
      ? [
          ...restoreSteps(message.metrics?.execution),
          ...(message.reasoning ? [{ type: 'reasoning' as const, text: message.reasoning, state: 'done' as const }] : []),
          ...(message.content ? [{ type: 'text' as const, text: message.content }] : []),
        ]
      : [{ type: 'text' as const, text: message.content }],
    citations: message.citations ?? [],
    attachments: (message.attachments ?? []).map(attachment => ({
      name: attachment.name,
      kind: attachment.type,
      url: attachment.url,
    })),
  }))
}

export function getMessageText(message: ChatMessage) {
  return message.parts
    .map(part => (part.type === 'text' ? part.text : ''))
    .join('')
}

export interface ChatTask {
  account: string
  id?: string
  temporary: boolean
  temporaryKey?: string
  title: string
  messages: ChatMessage[]
  payload: ChatStreamPayload
  draft: ComposerDraft
  controller: AbortController
  workspaceId: string
  mode: ApprovalMode
  agent?: AgentTurn
  approval?: ApprovalRequest & { resolve: (allowed: boolean) => void }
  queued: string[]
  truncated: string
  done: boolean
}

// Own streams and decisions outside the route. A page can detach and rebind
// without replaying an action or transferring its approval to another chat.
export const useChatTasks = defineStore('chat-tasks', () => {
  const chat = useChatStore()
  const debug = useDebugStore()
  const spaces = useWorkspaces()
  const permissions = useAgentPermissions()
  const route = useRoute()
  const router = useRouter()
  const running = shallowReactive(new Set<ChatTask>())
  const workspaceActivity = computed(() => {
    const groups = new Map<string, { approval: string[], running: string[], unread: string[] }>()
    function group(workspace: string) {
      let result = groups.get(workspace)
      if (!result) {
        result = { approval: [], running: [], unread: [] }
        groups.set(workspace, result)
      }
      return result
    }
    const active = new Set<string>()
    for (const task of running) {
      if (task.temporary || !task.id || task.account !== spaces.account) continue
      active.add(task.id)
      group(task.payload.workspaceId ?? task.workspaceId)[task.approval ? 'approval' : 'running'].push(task.id)
    }
    for (const [id, workspace] of Object.entries(chat.unread)) {
      if (workspace && !active.has(id) && route.params.conversationId !== id) group(workspace).unread.push(id)
    }
    return groups
  })
  // Temporary results have no server history. Keep only a background result
  // until the user returns to the temporary conversation, never on disk.
  const temporaryResult = shallowRef<ChatTask>()
  function takeTemporaryResult() {
    const result = temporaryResult.value
    temporaryResult.value = undefined
    return result
  }
  function markRead(id: string) {
    if (!Object.hasOwn(chat.unread, id)) return
    const remaining = { ...chat.unread }
    delete remaining[id]
    chat.unread = remaining
  }
  function notify(task: ChatTask, approvalId?: string) {
    if (task.account !== spaces.account || !task.agent) return
    const title = chat.conversations.find(c => String(c.id) === task.id)?.title
    const space = spaces.space?.entries.find(entry => entry.id === task.workspaceId)
    void notifyAgent({
      account: task.account, conversationId: task.id, started: task.agent.timeline.started, approvalId,
      title: task.temporary ? '临时对话' : title?.trim() || task.title,
      workspace: space?.name ?? '默认工作空间',
    })
  }

  function find(id: string | null, temporary = false) {
    return [...running].find(task => task.account === spaces.account &&
      (temporary ? task.temporary : !!id && task.id === id))
  }
  // Overlay running conversations while the API is still returning a previous
  // page. Keep the server's pinned order and pagination offsets intact.
  function withRunning(items: ChatConversation[], workspaceId?: string) {
    const active = new Map<string, ChatConversation>()
    for (const task of running) {
      const space = task.payload.workspaceId ?? task.workspaceId
      if (!task.id || task.temporary || task.account !== spaces.account || (workspaceId && space !== workspaceId)) continue
      const existing = items.find(item => String(item.id) === task.id)
      if (!existing?.pinned) active.set(task.id, existing ?? { id: task.id, workspaceId: space, title: task.title })
    }
    if (!active.size) return items
    return [
      ...items.filter(item => item.pinned),
      ...[...active.values()].reverse(),
      ...items.filter(item => !item.pinned && !active.has(String(item.id))),
    ]
  }
  function inWorkspace(id: string) {
    return [...running].some(t => t.account === spaces.account && (t.workspaceId === id || t.payload.workspaceId === id))
  }
  function decide(task: ChatTask, allowed: boolean) {
    task.approval?.resolve(allowed && task.account === spaces.account)
    task.approval = undefined
  }
  function stop(task: ChatTask) {
    decide(task, false)
    task.controller.abort()
  }
  watch(() => spaces.account, () => {
    temporaryResult.value = undefined
    for (const task of running) stop(task)
  }, { flush: 'sync' })

  const unsubscribe = onOpenTask(({ account, conversationId, started, approvalId }) => {
    if (account !== spaces.account) return
    if (approvalId && find(conversationId ?? null, !conversationId)?.approval?.id !== approvalId) return
    if (conversationId) {
      void router.push({ name: 'ChatConversation', params: { conversationId } })
    } else {
      const temporary = find(null, true) ?? temporaryResult.value
      if (temporary?.agent?.timeline.started === started) void router.push({ name: 'ChatTemporary' })
    }
  })
  if (unsubscribe) onScopeDispose(unsubscribe)

  function refreshTitle(task: ChatTask) {
    const { id, account } = task
    if (!id || account !== spaces.account) return
    void chat.loadConversations().then(() => {
      if (route.params.conversationId !== id || account !== spaces.account) return
      const item = chat.conversations.find(c => String(c.id) === id)
      if (item) chat.setActiveConversation(id, item.title)
    })
  }

  function start(messages: ChatMessage[], payload: ChatStreamPayload, research: boolean, mode?: ApprovalMode, temporaryKey?: string) {
    // An unconfigured project on this device uses the default space.
    // Keep this snapshot across page changes and queued follow-up turns.
    const workspaceId = spaces.space?.entries.find(entry => entry.id === payload.workspaceId)?.id ?? 'default'
    const task = reactive<ChatTask>({
      account: spaces.account, id: payload.conversationId, title: chat.activeTitle,
      temporary: !!payload.temporary, temporaryKey, messages, payload, draft: plainDraft(),
      workspaceId, mode: restrictMode(mode ?? permissions.defaultMode, permissions.ceiling),
      controller: new AbortController(), queued: [], truncated: '', done: false,
    })
    running.add(task)
    void execute(task, research)
    return task
  }

  async function execute(task: ChatTask, research: boolean) {
    const { controller, messages, payload } = task
    const userMessage = messages.at(-2)!
    const assistant = messages.at(-1)!
    let completed = false
    let finished = false
    try {
      if (research) {
        assistant.timeline = { title: payload.messages.at(-1)?.content || '研究任务', started: Date.now(), events: [] }
        if (!task.temporary) debug.track(assistant.timeline)
        task.agent = {
          timeline: assistant.timeline, temporaryKey: task.temporaryKey, account: task.account, workspaceId: task.workspaceId,
          pending: task.queued, accepted: [], finalizing: false,
          download(file) {
            if (controller.signal.aborted) return
            assistant.downloads = [...(assistant.downloads ?? []).filter(item => item.id !== file.id), file]
          },
          applied(message) {
            task.agent?.accepted.push(message)
            const extra = '\n\n补充要求：' + message
            userMessage.parts.push({ type: 'text', text: extra })
            payload.messages.at(-1)!.content += extra
          },
          getMode: () => restrictMode(task.mode, permissions.ceiling),
          progress(value) { if (!controller.signal.aborted) assistant.progress = value },
          approve(request) {
            if (controller.signal.aborted) return Promise.resolve(false)
            return new Promise(resolve => {
              task.approval = { ...request, resolve }
              notify(task, request.id)
            })
          },
        }
      }
      const stream = task.agent ? agentStream : chatApi.stream
      await stream(payload, {
        onStart(data) {
          if (controller.signal.aborted || task.temporary || task.account !== spaces.account) return
          if (!task.id && data.conversationId) {
            task.id = String(data.conversationId)
            payload.conversationId = task.id
          }
          if (!task.id) return
          void chat.loadConversations()
        },
        onCache: (cache) => { assistant.metrics = { ...assistant.metrics, cache } },
        onContext: (context) => { assistant.metrics = { ...assistant.metrics, context } },
        onUsage: (usage) => { assistant.metrics = { ...assistant.metrics, usage } },
        onCitations: (sources) => {
          assistant.citations = sources
        },
        onTrace: (traceId) => {
          assistant.traceId = traceId
        },
        onReasoning: (delta) => {
          let part = assistant.parts.find(item => item.type === 'reasoning') as Extract<ChatPart, { type: 'reasoning' }> | undefined
          if (!part) {
            part = { type: 'reasoning', text: '', state: 'streaming' }
            assistant.parts.push(part)
          }
          part.text += delta
        },
        onText: (delta) => {
          const reasoning = assistant.parts.find(item => item.type === 'reasoning')
          if (reasoning) reasoning.state = 'done'
          let part = assistant.parts.find(item => item.type === 'text') as Extract<ChatPart, { type: 'text' }> | undefined
          if (!part) {
            part = { type: 'text', text: '' }
            assistant.parts.push(part)
          }
          part.text += delta
        },
        onTool: (data) => {
          let part = assistant.parts.find((item): item is ToolStep => item.type === 'tool' && item.toolCallId === data.id)
          if (!part) {
            part = { type: 'tool', name: data.name, toolCallId: data.id, state: 'input-available' }
            assistant.parts.push(part)
          }
          if (data.arguments) part.input = data.arguments
          if (data.title) part.title = data.title
          if (data.plan) part.plan = data.plan
          if (data.status === 'done' || data.status === 'error')
            finishStep(part, data.output ?? '', data.failed || data.status === 'error')
        },
        onDone(data) {
          completed = true
          finished = true
          if (data.assistantMessageId) assistant.serverId = String(data.assistantMessageId)
          if (controller.signal.aborted || task.temporary) return
          if (assistant.serverId && assistant.downloads) spaces.downloads.set(assistant.serverId, assistant.downloads)
          // The title is generated asynchronously after the answer.
          refreshTitle(task)
          for (const delay of [1500, 3500, 7000]) window.setTimeout(() => refreshTitle(task), delay)
        },
        onError(message) {
          finished = true
          assistant.error = [assistant.error, message].filter(Boolean).join('\n')
        },
        onTruncated(message) {
          finished = true
          task.truncated = message || '生成已停止，请重新尝试'
          if (!task.agent && messages.at(-1) === assistant) messages.pop()
          toast.error(task.truncated)
          void chat.loadConversations()
        },
      }, controller.signal, task.agent!)
      if (!finished && !controller.signal.aborted)
        assistant.error ||= '回答流意外中断，未收到完成信号。'
    } catch (err) {
      if (controller.signal.aborted) assistant.parts.push({ type: 'text', text: '已停止生成' })
      else assistant.error ||= '请求失败。' + readableError(err)
    } finally {
      for (const part of assistant.parts) {
        if (part.type === 'reasoning') part.state = 'done'
        if (part.type === 'tool' && part.state === 'input-available') part.state = 'output-error'
      }
      decide(task, false)
      const queued = task.queued.splice(0).join('\n')
      const success = completed && !assistant.error && !controller.signal.aborted
      if (queued && success) {
        // Follow-ups received during final generation belong to this chat
        // even if the user has since opened another workspace.
        messages.push({ id: 'user-' + Date.now(), role: 'user', parts: [{ type: 'text', text: queued }] },
          { id: 'assistant-' + Date.now(), role: 'assistant', parts: [] })
        task.payload = { ...payload, regenerate: undefined, editMessageIndex: undefined,
          attachments: undefined, skillRefs: undefined,
          messages: messages.map(m => ({ role: m.role, content: getMessageText(m) })).filter(m => m.content.trim()) }
        void execute(task, research)
      } else {
        if (queued) {
          const prefix = queued + (task.draft.text ? '\n' : '')
          task.draft = { text: prefix + task.draft.text,
            skills: task.draft.skills.map(ref => ({ ...ref, start: ref.start + prefix.length })) }
        }
        task.done = true
        running.delete(task)
        if (research && success && task.account === spaces.account) {
          if (task.temporary && route.name !== 'ChatTemporary') temporaryResult.value = task
          if (task.id && (route.name !== 'ChatConversation' || route.params.conversationId !== task.id))
            chat.unread = { ...chat.unread, [task.id]: task.payload.workspaceId ?? task.workspaceId }
          notify(task)
        }
      }
    }
  }
  return { running, find, withRunning, inWorkspace, start, stop, decide, workspaceActivity, markRead, temporaryResult, takeTemporaryResult }
})
