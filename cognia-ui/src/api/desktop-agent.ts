import { diagramContext } from '@/lib/diagram-context'
import type { PluginAction, PluginState } from '@/lib/plugin-catalog'
import { parseAction, actionFailure, oversized } from '../../electron/agent-action'
import { useStorage } from '@vueuse/core'
import { nextTick } from 'vue'
import { actionUpdate } from '@/components/agent-steps'
import { readableError, saveHistory } from '@/lib/agent-history'
import { addPlanningCall, emptyPlanning } from '@/lib/chat-metrics'
import { estimate } from '../../electron/agent-context'
import { begin, finish, type Span, type Timeline } from '@/lib/trace-timeline'
import type { AgentHooks, AgentNotice, Definition } from '../../electron/agent'
import { chatApi, type ChatStreamHandlers, type ChatStreamPayload } from './chat'
import type { Skill } from '@/types/api'
import type { FileApp } from '../../electron/output-apps'
import { toast } from 'vue-sonner'
import type { Download, OutputTurn } from '../../electron/local-files'
import { http } from './http'

import type { ApprovalMode, Workspace } from '../../electron/policy'
import type { WorkspaceAction } from '../../electron/workspace'

export type WindowControl = 'minimize' | 'maximize' | 'close'

interface Bridge {
  isElectron: boolean
  notifyAgent(notice: AgentNotice): Promise<boolean>
  onOpenTask(open: (notice: AgentNotice) => void): () => void
  platform: string
  windowControl(action: WindowControl): Promise<void>
  plugins(account:string, action:PluginAction): Promise<PluginState>
  localSkills(): Promise<Skill[]>
  outputs(account: string, conversation: string, times: number[]): Promise<Record<number, Download[] | null>>
  previewImage(id: string, account: string): Promise<string>
  fileIcon(id: string, account: string): Promise<string | undefined>
  fileApps(id: string, account: string, refresh?: boolean): Promise<FileApp[]>
  fileAction(id: string, account: string, action: 'open' | 'reveal' | 'choose', application?: string): Promise<void>
  saveDownload(id: string, account: string): Promise<boolean>
  pickFolders(account: string, append: boolean): Promise<SelectedFolder[]>
  workspace(account: string, action: WorkspaceAction): Promise<Workspace>
  runAgent(account: string, tools: Definition[], hooks: AgentHooks & { started(id: string): void }, workspaceId: string, getMode: () => ApprovalMode, history?: OutputTurn, temporaryKey?: string): Promise<string>
  stopAgent(id: string): Promise<void>
}

const bridge = import.meta.env.MODE === 'desktop'
  ? (window as Window & { electronAPI?: Bridge }).electronAPI
  : undefined
export const supportsAgent = !!bridge?.isElectron && typeof bridge.runAgent === 'function'

export const completionAlerts = useStorage('cognia.agent.completion-alerts', true, undefined, { writeDefaults: false })

export const approvalAlerts = useStorage('cognia.agent.approval-alerts', true, undefined, { writeDefaults: false })
export const onOpenTask = (open: (notice: AgentNotice) => void) => bridge?.onOpenTask(open)

export async function notifyAgent(notice: AgentNotice) {
  if (!bridge || !(notice.approvalId ? approvalAlerts.value : completionAlerts.value)) return
  try {
    const play = await bridge.notifyAgent(notice)
    if (!play) return
    const audio = new AudioContext()
    const start = audio.currentTime
    for (const [offset, pitch] of [[0, 659], [0.13, 880]]) {
      const tone = audio.createOscillator()
      const gain = audio.createGain()
      tone.frequency.value = pitch
      gain.gain.setValueAtTime(0, start + offset)
      gain.gain.linearRampToValueAtTime(0.08, start + offset + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.38)
      tone.connect(gain).connect(audio.destination)
      tone.start(start + offset)
      tone.stop(start + offset + 0.4)
    }
    setTimeout(() => void audio.close(), 900)
  } catch { /* Notification and audio availability must not affect the completed answer. */ }
}

export const desktopPlatform = supportsAgent ? bridge?.platform : undefined
export const windowControl = (action: WindowControl) => bridge?.windowControl(action)
export const localSkills = () => bridge?.localSkills() ?? Promise.resolve([])
export const saveDownload = (id: string, account: string) => bridge?.saveDownload(id, account)
export type { Download, FileApp }
export async function savedOutputs(account: string, conversation: string, times: number[]) {
  const results: Record<number, Download[] | null> = {}
  if (bridge) {
    for (let i = 0; i < times.length; i += 100)
      Object.assign(results, await bridge.outputs(account, conversation, times.slice(i, i + 100)))
  }
  return results
}
export const previewImage = (id: string, account: string) => bridge?.previewImage(id, account)
export const fileIcon = (id: string, account: string) => bridge?.fileIcon(id, account)
export const fileApps = (id: string, account: string, refresh?: boolean) => bridge?.fileApps(id, account, refresh) ?? Promise.resolve([])
export const fileAction = (id: string, account: string, action: 'open' | 'reveal' | 'choose', application?: string) =>
  bridge?.fileAction(id, account, action, application)

export function managePlugins(account:string, action:PluginAction) {
  if (!bridge) throw new Error('请在桌面客户端管理插件')
  return bridge.plugins(account,action)
}

export function getWorkspace(account: string, action: WorkspaceAction = 'get') {
  if (!bridge) throw new Error('工作空间仅在客户端可用')
  return bridge.workspace(account, action)
}

export interface SelectedFolder { id: string, path: string }
export function pickFolders(account: string, append: boolean) {
  if (!bridge) throw new Error('工作空间仅在客户端可用')
  return bridge.pickFolders(account, append)
}

export interface AgentTurn {
  timeline: Timeline
  temporaryKey?: string
  workspaceId: string
  account: string
  pending: string[]
  accepted: string[]
  finalizing: boolean
  download: (file: Download) => void
  applied: (text: string) => void
  getMode: () => ApprovalMode
  approve: NonNullable<AgentHooks['approve']>
  progress: NonNullable<AgentHooks['progress']>
}

export async function agentStream(payload: ChatStreamPayload, handlers: ChatStreamHandlers, signal: AbortSignal, turn: AgentTurn) {
  if (!bridge || !supportsAgent) throw new Error('Agent 仅在 Electron 客户端可用')
  const { modelId, channelIds, webSearch } = payload
  // Guidance goes into the planning context, then into the persisted user turn.
  const prefix = payload.supplementalContext ? payload.supplementalContext + '\n\n' : ''
  const withSkill = (context: string) => prefix + context
  const initialMessages = payload.messages.map(message => ({ ...message }))
  const scope = { modelId, channelIds, webSearch }
  const trace = turn.timeline
  const planning = emptyPlanning()
  let round = 1
  let folded = 0
  let notice: string | undefined
  let submitted: Awaited<ReturnType<typeof chatApi.submitTurn>> | undefined
  let memoryTicket: string | undefined
  let text = ''
  let done = false
  let tool: Span | undefined
  const generated: string[] = []
  function note(kind: 'user' | 'context', name: string, result: unknown) {
    const span = begin(trace, kind, name, round, { source: kind === 'user' ? '用户' : '任务上下文' })
    finish(trace, span, result)
  }
  note('user', '用户输入', trace.title)
  function apply(message: string) {
    note('user', '补充要求', message)
    turn.applied(message)
  }
  let runId: string | undefined
  const stop = () => { if (runId) void bridge.stopAgent(runId) }
  signal.addEventListener('abort', stop, { once: true })
  try {
    if (!payload.temporary) {
      // Commit the user turn once. Planning calls remain temporary and never duplicate it.
      submitted = await chatApi.submitTurn({ ...payload, supplementalContext: undefined }, signal)
      signal.throwIfAborted()
      payload = { ...payload, conversationId: submitted.conversationId, regenerate: undefined, editMessageIndex: undefined }
      handlers.onStart?.({ model: '', provider: '', supportsTools: true, conversationId: submitted.conversationId })
    }
    const setup = begin(trace, 'context', '加载工具', round, { input: scope })
    const definitions = await http.post<Definition[]>('/chat/tools', scope, { signal })
    signal.throwIfAborted()
    definitions.push(...submitted?.memoryTools ?? [])
    finish(trace, setup, definitions.map(d => d.function.name))
    const supplementalContext = await bridge.runAgent(turn.account, definitions, {
      started(id) {
        runId = id
        if (signal.aborted) stop()
      },
      ...diagramContext(initialMessages),
      contextChars: 48000 - prefix.length,
      initialTokens: estimate(prefix) + initialMessages.reduce((sum, item) => sum + estimate(item.content) + 4, 0),
      takeGuidance: () => {
        const additions = turn.pending.splice(0)
        for (const message of additions) apply(message)
        return additions
      },
      historyError() { toast.warning('文件已生成，但保存文件卡片失败') },
      download(file) {
        generated.push(file.name)
        turn.download(file)
      },
      async approve(request) {
        const span = begin(trace, 'approval', (request.elevated ? '管理员审批 · ' : '审批 · ') + request.name, round,
          { input: request.details, source: request.reason })
        const allow = await turn.approve(request)
        finish(trace, span, allow ? '允许本次' : '拒绝', signal.aborted ? 'stopped' : allow ? 'done' : 'denied')
        return allow
      },
      progress(value) {
        round = Math.max(1, value.steps)
        if (value.folded > folded) {
          note('context', '折叠工作记录', { added: value.folded - folded, total: value.folded })
          folded = value.folded
        }
        if (value.notice) notice = value.notice
        if (value.notice) note('context', '停止规划', value.notice)
        turn.progress(value)
      },
      cancelled: () => signal.aborted,
      async report(event) {
        if (event.status === 'running') {
          event = { ...event, plan: actionUpdate(event.name, event.plan, planning.toolSteps === 0) }
          generated.length = 0
          tool = begin(trace, 'tool', event.name, round, { input: event.arguments, schema: event.schema,
            source: event.plan, title: event.title })
        } else if (tool) {
          if (generated.length && !tool.title && !event.failed) {
            tool.title = ('生成 ' + generated.join('、')).slice(0, 64)
            event = { ...event, title: tool.title }
          }
          finish(trace, tool, event.output, event.failed ? 'failed' : (event.output === '用户拒绝了本次操作' || event.output === '系统授权已取消') ? 'denied' : 'done')
          planning.toolSteps++
          planning.toolMs += (tool.end ?? tool.start) - tool.start
          tool = undefined
        }
        handlers.onTool?.(event)
        // Let Vue commit the public update before the preload starts the action.
        if (event.status === 'running') await nextTick()
      },
      async remote(name, args) {
        if (name.startsWith('memory_')) {
          const ticket = memoryTicket
          memoryTicket = undefined
          if (!ticket || !submitted || payload.temporary) throw new Error('记忆未启用或操作无效，请勿保存敏感信息')
          return http.post<string>('/chat/memory/execute', { ticket, tool: name,
            conversationId: submitted.conversationId, userMessageId: submitted.userMessageId }, { signal })
        }
        return http.post<string>(`/chat/tools/${encodeURIComponent(name)}`, { scope, arguments: args }, { signal, timeout: 150000 })
      },
      async infer(context, options) {
        const span = begin(trace, 'model', '规划下一步', round,
          { input: { modelId, ...options, contextChars: context.length, effort: payload.effort }, source: 'Agent' })
        memoryTicket = undefined
        let promptTokens = 0
        let completionTokens = 0
        let info: import('./chat').ChatContextInfo | undefined
        let answer = ''
        let complete = false
        let truncated = false
        await chatApi.stream({
          ...options, jsonOutput: true, conversationId: submitted?.conversationId, workspaceId: payload.temporary ? 'default' : undefined, modelId, messages: initialMessages, attachments: payload.attachments,
          skillId: payload.skillId, skillRefs: payload.skillRefs, temporary: true, supplementalContext: withSkill(context),
          effort: payload.effort, debugToolsEnabled: false,
        }, {
          onContext(value) {
            info = value
            handlers.onContext?.(value)
            if (value.compressed || value.droppedMessages) note('context',
              value.compressed ? (value.summaryTokens ? '生成历史摘要' : '复用历史摘要') : '整理历史消息', value)
          },
          onUsage(usage) {
            span.usage = usage
            addPlanningCall(planning, usage)
            promptTokens = usage.promptTokens
            completionTokens = usage.completionTokens
          },
          onText: chunk => { answer += chunk },
          onTruncated: () => { truncated = true },
          onError: error => { throw new Error(error) },
          onDone: event => { complete = true; memoryTicket = event.memoryTicket },
        }, signal).catch(error => {
          finish(trace, span, String(error), signal.aborted ? 'stopped' : 'failed')
          throw error
        })
        if (!complete && !truncated) {
          finish(trace, span, '规划请求未完成', 'failed')
          throw new Error('规划请求未完成')
        }
        const action = truncated ? undefined : parseAction(answer)
        const valid = !!action && !oversized(action)
        if (!valid) span.name = action ? '规划参数过长' : actionFailure(answer, truncated)
        const result = valid ? answer : { characters: answer.length, outputLimit: options.outputLimit,
          completionTokens, truncated }
        finish(trace, span, action?.tool.startsWith('memory_') ? { tool: action.tool } : result, turn.pending.length ? 'skipped' : valid ? 'done' : 'failed')
        return { text: answer, truncated, promptTokens: promptTokens || info?.usedTokens, completionTokens,
          maxTokens: info?.maxTokens, compressionThreshold: info?.compressionThreshold, summaryTokens: info?.summaryTokens }
      },
    }, turn.workspaceId, turn.getMode, submitted && { conversation: submitted.conversationId, started: trace.started }, turn.temporaryKey)
    signal.throwIfAborted()
    turn.finalizing = true
    for (const message of turn.pending.splice(0)) apply(message)
    const execution = submitted && saveHistory(trace, submitted.userMessageId, notice)
    const final = begin(trace, 'model', '生成回答', round, { source: 'Agent', input: { modelId, effort: payload.effort } })
    await chatApi.stream({ ...payload, planning, execution, allowContextSummary: false, debugToolsEnabled: false,
      supplementalContext: withSkill(supplementalContext) }, {
      ...handlers,
      onText(chunk) { text += chunk; handlers.onText?.(chunk) },
      onUsage(usage) { final.usage = usage; handlers.onUsage?.(usage) },
      onTruncated(message) { throw new Error(message || '模型提前停止了生成') },
      onError(message) { throw new Error(message) },
      onDone(value) {
        if (!text.trim()) throw new Error('模型未返回最终回答')
        done = true
        finish(trace, final, text)
        handlers.onDone?.(value)
      },
    }, signal)
    if (!done) throw new Error('回答流意外中断，未收到完成信号。')
  } catch (error) {
    if (done) return
    const stage = !submitted && !payload.temporary ? '保存提问' : turn.finalizing ? '生成最终回答' : tool ? '调用工具' : '规划任务'
    const reason = signal.aborted ? '已停止生成' : stage + '时出错。' + readableError(error)
    for (const span of trace.events) {
      if (span.status === 'running') finish(trace, span, reason, signal.aborted ? 'stopped' : 'failed')
    }
    finish(trace, begin(trace, 'context', '任务中断', round), reason, signal.aborted ? 'stopped' : 'failed')
    if (!signal.aborted) handlers.onError?.(reason)
    if (submitted) {
      try {
        await chatApi.interrupt(submitted.conversationId, saveHistory(trace, submitted.userMessageId, notice),
          planning, [text, reason].filter(Boolean).join('\n\n'))
      } catch (saveError) {
        if (!signal.aborted) handlers.onError?.('本次中断记录未能保存。' + readableError(saveError))
      }
    }
    if (signal.aborted) throw error
  } finally {
    for (const span of trace.events) {
      if (span.status === 'running') finish(trace, span, undefined, signal.aborted ? 'stopped' : 'failed')
    }
    trace.end = Date.now() - trace.started
    signal.removeEventListener('abort', stop)
  }
}
