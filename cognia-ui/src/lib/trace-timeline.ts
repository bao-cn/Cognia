export type Kind = 'user' | 'context' | 'model' | 'tool' | 'approval'
export type Outcome = 'running' | 'done' | 'failed' | 'denied' | 'skipped' | 'stopped'
export interface Span {
  kind: Kind
  name: string
  round: number
  start: number
  end?: number
  status: Outcome
  source?: string
  title?: string
  input?: unknown
  result?: unknown
  schema?: unknown
  usage?: unknown
}

export interface Timeline {
  title: string
  started: number
  end?: number
  events: Span[]
}

export function begin(trace: Timeline, kind: Kind, name: string, round: number, fields: Partial<Span> = {}) {
  const index = trace.events.push({ kind, name, round, start: Date.now() - trace.started,
    status: 'running', ...fields }) - 1
  return trace.events[index]!
}

export function finish(trace: Timeline, span: Span, result?: unknown, status: Outcome = 'done') {
  span.end = Math.max(span.start, Date.now() - trace.started)
  span.status = status
  span.result = result
}

export function within(span: Span, start: number, end: number) {
  return span.start <= end && (span.end ?? Infinity) >= start
}

export function formatMs(ms: number) {
  return ms < 1000 ? Math.round(ms) + ' ms' : ms < 60000 ? (ms / 1000).toFixed(2) + ' s'
    : Math.floor(ms / 60000) + ' 分 ' + Math.floor(ms % 60000 / 1000) + ' 秒'
}

// Earlier traces recorded the duration but not the start of a tool call.
// Place those immediately after the corresponding model response.
export function fromServer(trace: Record<string, any>, title: string, duration: number): Timeline {
  const events: Span[] = []
  const ends = new Map<number, number>()
  const started = Date.parse(String(trace.startedAt ?? '').replace(' ', 'T'))
  if (title) events.push({ kind: 'user', round: 1, name: '用户输入', start: 0, end: 0, status: 'done', result: title, source: '用户' })
  for (const stage of trace.stages ?? []) {
    const start = Number(stage.startMs ?? 0)
    const end = start + Number(stage.durationMs ?? 0)
    const match = /^llm\.round(\d+)/.exec(stage.name)
    const round = match ? Number(match[1]) + 1 : 1
    if (match) ends.set(round, end)
    events.push({ kind: match ? 'model' : 'context', round, start, end, name: stage.name,
      status: stage.status === 'SUCCESS' ? 'done' : stage.status === 'FAILED' ? 'failed' : 'stopped',
      result: stage.detail ?? (match ? stage : trace[stage.name] ?? stage), source: '服务端' })
  }
  for (const call of trace.tools?.calls ?? []) {
    const round = Number(call.round ?? 0) + 1
    const start = Number(call.startMs ?? ends.get(round) ?? 0)
    const end = start + Number(call.durationMs ?? 0)
    ends.set(round, end)
    events.push({ kind: 'tool', round, start, end, name: call.name, status: call.error ? 'failed' : 'done',
      input: call.arguments, result: call.output ?? call.error, source: call.startMs == null ? '服务端 · 估算起点' : '服务端' })
  }
  events.sort((a, b) => a.start - b.start)
  return { title, started, end: duration, events }
}
