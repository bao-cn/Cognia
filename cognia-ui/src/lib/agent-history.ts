import type { Span, Timeline } from './trace-timeline'
import { finishStep, type ToolStep } from '../components/agent-steps.ts'

export interface TurnHistory {
  userMessageId: string
  started: number
  end: number
  notice?: string
  events: Span[]
}

function clip(value: string, limit: number) {
  if (value.length <= limit) return value
  if (limit < 10) return ''
  return value.slice(0, limit - 8).replace(/[\uD800-\uDBFF]$/, '') + '…（已截取）'
}

export function readableError(error: unknown) {
  let message = error instanceof Error ? error.message : String(error || '')
  try { message = JSON.parse(message)?.message || message } catch { /* Plain text. */ }
  if (/Failed to fetch|Network Error|network request failed/i.test(message)) return '网络连接中断，请检查网络和服务状态后重试。'
  if (/<(!doctype|html)/i.test(message)) return '服务返回了异常页面，请检查后端服务后重试。'
  return clip(redact(String(message).replace(/^Error: /, '')), 500) || '未收到有效响应，请重试。'
}

function redact(text: string) {
  return text.replace(/bearer\s+[^\s"']+/gi, 'Bearer [已隐藏]').replace(/(bearer\s+|(?:password|secret|token|api[_-]?key|authorization)["']?\s*[:=]\s*["']?)([^\s"']+)/gi, '$1[已隐藏]')
}

// Only persist what is needed for display. No planner replies, model prompts,
// approval payloads, tool schemas or unbounded file bodies.
export function saveHistory(trace: Timeline, userMessageId: string, notice?: string): TurnHistory {
  const all = trace.events.filter(span => span.kind !== 'user')
  const end = Math.max(0, Date.now() - trace.started, ...all.map(span => span.end ?? span.start))
  const events: Span[] = []
  let remaining = 131072
  for (const span of all.slice(-512).reverse()) {
    const { kind, round, start, status } = span
    const event: Span & { input?: string, result?: string } = { kind, name: clip(span.name, 150), round, start: Math.max(0, start),
      end: Math.max(0, span.end ?? end), status: status === 'running' ? 'stopped' : status }
    if (kind === 'tool') {
      if (span.title) event.title = clip(redact(span.title), 80)
      event.source = clip(redact(span.source ?? ''), 300)
      let args = String(span.input ?? '')
      try {
        args = JSON.stringify(JSON.parse(args), (key, value) =>
          /^(password|authorization|token|api[_-]?key|secret|content|lines|appendLines|oldText|newText|changes|slides|paragraphs|sheets)$/i.test(key) ? '[已隐藏]' : value, 2)
      } catch { /* Already text. */ }
      // Never retain arguments that the user declined to authorize.
      if (span.name === 'mcp_call') {
        try {
          const {plugin,tool,pluginName} = JSON.parse(args)
          args = JSON.stringify({plugin,tool,pluginName})
        } catch { args = '' }
      }
      if (status === 'denied' || span.name.startsWith('memory_')) args = ''
      event.input = clip(redact(args), Math.min(4096, remaining))
      remaining -= event.input.length
      const output = span.name.startsWith('memory_') ? '' : span.name.startsWith('mcp_') && status !== 'denied' ? '插件返回内容不保存到历史轨迹' : String(span.result ?? '')
      event.result = clip(redact(output), Math.min(8192, remaining))
      remaining -= event.result.length
    } else if (kind === 'model' && status === 'failed' && span.result && typeof span.result === 'object') {
      const data = span.result as Record<string, unknown>
      const count = (value: unknown) => Number.isSafeInteger(value) ? value : undefined
      if (count(data.characters) !== undefined) {
        event.result = clip(JSON.stringify({ characters: data.characters, outputLimit: count(data.outputLimit),
          completionTokens: count(data.completionTokens), truncated: data.truncated === true }), remaining)
        remaining -= event.result.length
      }
    } else if (kind === 'approval' || status === 'failed' && kind !== 'model') {
      event.result = clip(redact(String(span.result ?? '')), Math.min(500, remaining))
      remaining -= event.result.length
    }
    events.push(event)
  }
  if (all.length > 512 || remaining < 10) notice = '记录较长，部分早期详情已省略。' + (notice ?? '')
  return { userMessageId, started: trace.started, end, notice: notice && clip(notice, 300), events: events.reverse() }
}

export function restoreSteps(history?: TurnHistory) {
  return (history?.events ?? []).filter(span => span.kind === 'tool').map((span, index) => {
    const step: ToolStep = { type: 'tool', toolCallId: 'saved-' + index, name: span.name,
      input: String(span.input ?? ''), plan: span.source, title: span.title, state: 'input-available' }
    finishStep(step, String(span.result ?? ''), span.status === 'failed' || span.status === 'stopped')
    if (span.status === 'denied') step.state = 'output-denied'
    return step
  })
}

export function restoreTimeline(history: TurnHistory, title: string): Timeline {
  return { title, started: history.started, end: history.end, events: [
    { kind: 'user', name: '用户输入', status: 'done', start: 0, end: 0, round: 1, result: title },
    ...history.events,
  ] }
}
