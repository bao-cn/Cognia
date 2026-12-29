export interface AgentAction {
  tool: string
  plan?: string
  title?: string
  milestone?: string
  arguments: Record<string, unknown>
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

// Relax only unambiguous syntax. In particular never complete a truncated
// object, guess missing quotes, or change the code inside a valid string.
function decode(text: string): unknown {
  try { return JSON.parse(text) } catch { /* inspect non-standard whitespace below */ }
  let fixed = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted && c === '\\') {
      fixed += c + (text[++i] ?? '')
      continue
    }
    if (c === '"') quoted = !quoted
    if (quoted && (c === '\n' || c === '\r' || c === '\t')) {
      fixed += JSON.stringify(c).slice(1, -1)
      continue
    }
    if (!quoted && c === ',') {
      let end = i + 1
      while (end < text.length && /\s/.test(text[end]!)) end++
      if (text[end] === '}' || text[end] === ']') {
        let prev = i - 1
        while (prev >= 0 && /\s/.test(text[prev]!)) prev--
        if (prev >= 0 && !'[,{'.includes(text[prev]!)) continue
      }
    }
    fixed += c
  }
  return JSON.parse(fixed)
}

// Only accept a single complete action. Never extract executable JSON from
// prose, examples, hidden reasoning, a batch, or a partially streamed object.
export function parseAction(reply: string): AgentAction | undefined {
  const text = reply.trim().replace(/^<think>[\s\S]*?<\/think>\s*/i, '')
  const fenced = text.match(/^`{3}(?:json)?\s*([\s\S]*?)\s*`{3}$/i)
  try {
    let value = decode(fenced?.[1] ?? text)
    if (typeof value === 'string') value = decode(value)
    if (!object(value)) return
    const plan = typeof value.plan === 'string' ? value.plan.trim().slice(0, 200) : undefined
    const title = typeof value.title === 'string'
      ? value.title.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 64) : ''
    const milestone = typeof value.milestone === 'string' ? value.milestone.trim().slice(0, 120) : ''
    if (Object.hasOwn(value, 'tool_calls')) {
      if ('name' in value || 'tool' in value || 'function' in value || 'action' in value || !Array.isArray(value.tool_calls)
        || value.tool_calls.length !== 1) return
      value = value.tool_calls[0]
    }
    if (!object(value)) return
    if (object(value.function)) {
      if ('name' in value || 'tool' in value || 'action' in value) return
      value = value.function
    }
    if (!object(value)) return
    const names = [value.tool, value.action, value.name].filter(v => v !== undefined)
    if (names.length !== 1 || typeof names[0] !== 'string' || !names[0].trim()) return
    const tool = names[0].trim()
    const inputs = [value.arguments, value.args, value.action_input, value.parameters, value.input].filter(v => v != null)
    if (inputs.length > 1) return
    const args = typeof inputs[0] === 'string' ? decode(inputs[0]) : inputs[0] ?? {}
    if (!object(args)) return
    if (tool === 'write_file' && 'lines' in args) {
      if ('content' in args || !Array.isArray(args.lines) || !args.lines.length
        || !args.lines.every(line => typeof line === 'string')) return
      args.content = args.lines.join('\n')
      delete args.lines
    }
    return { tool, plan, ...(title ? { title } : {}), ...(milestone ? { milestone } : {}), arguments: args }
  } catch {
    return
  }
}

// Only coarse classifications and counters leave the planning loop on failure.
export function actionFailure(reply: string, truncated: boolean) {
  if (truncated) return '规划输出被截断'
  const text = reply.trim().replace(/^<think>[\s\S]*?<\/think>\s*/i, '')
    .replace(/^```(?:json)?\s*|\s*```$/gi, '')
  if (!text) return '规划输出为空'
  if (text.startsWith('{') && !text.endsWith('}')) return '规划 JSON 不完整'
  try { JSON.parse(text); return '规划动作结构无效' }
  catch { return '规划 JSON 格式无效' }
}

export function oversized(action: AgentAction) {
  const diagram = action.tool === 'mcp_call' && action.arguments.tool === 'export_png'
    && ['drawio','mermaid'].includes(String(action.arguments.plugin))
  const limit = diagram || ['office_edit', 'office_create'].includes(action.tool) ? 128000 : 24000
  return JSON.stringify(action.arguments).length > limit
}
