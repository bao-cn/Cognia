export interface ToolStep {
  type: 'tool'
  toolCallId?: string
  name: string
  plan?: string
  title?: string
  input?: string
  state: 'input-available' | 'output-available' | 'output-error' | 'output-denied'
  output?: string
  exit?: number | string
}
export type AgentStep = ToolStep | { type: 'reasoning', text: string, state: 'streaming' | 'done' }

const labels: Record<string, string> = {
  read_file: '读取文件', write_file: '写入文件', edit_file: '编辑文件', file_info: '读取文件信息',
  list_files: '列出文件', list_directory: '查看目录', make_directory: '创建目录', search_text: '搜索文本',
  memory_search: '检索记忆', memory_append: '追加记忆', memory_edit: '更新记忆',
  mcp_list: '查询插件工具', mcp_call: '调用插件',
  office_create: '创建 Office 文件', office_convert: '转换 Office 文件',
  calculate: '计算', office_read: '读取 Office 文件', office_edit: '编辑 Office 文件',
  web_search: '搜索网页', web_fetch: '提取网页内容', rag_retrieve: '检索知识库', rerank: '重排结果',
  run_command: '执行命令', recall_observation: '回看记录',
}

export function toolLabel(name: string) {
  return Object.hasOwn(labels, name) ? labels[name] : name
}

export function toolTitle(step: ToolStep) {
  let label = toolLabel(step.name)
  let detail: string | undefined
  try {
    const args = JSON.parse(step.input || '{}')
    if (step.name === 'run_command' && args.elevated === true) label = '管理员命令'
    if (step.name.startsWith('mcp_')) detail = [args.pluginName || args.plugin, args.tool || args.query].filter(Boolean).join(' · ')
    if (step.name === 'run_command' && typeof args.program === 'string' && Array.isArray(args.args ?? []))
      detail = [args.program, ...(args.args ?? []).filter((value: unknown) => typeof value === 'string')].join(' ')
    else detail ||= args.output || args.path || args.query || args.expression || args.url
  } catch { /* Some server tools return a plain text summary. */ }
  return typeof detail === 'string' && detail ? label + ' · ' + detail.slice(0, 200) : label
}

export function finishStep(step: ToolStep, output: string, failed = false) {
  step.output = output
  step.exit = undefined
  if (output === '用户拒绝了本次操作' || output === '系统授权已取消') {
    step.state = 'output-denied'
    return
  }
  if (step.name === 'run_command') {
    try {
      const result = JSON.parse(output)
      if (result.exit !== undefined) {
        failed ||= result.exit !== 0
        step.exit = result.exit
        step.output = [result.stdout, result.stderr, result.error].filter(Boolean).join('\n')
      }
    } catch { /* Preserve truncated command output. */ }
  }
  step.state = failed || /^(工具失败|工具执行失败|抓取失败|搜索失败)/.test(output)
    ? 'output-error' : 'output-available'
}

export function failureSummary(step: ToolStep) {
  const reason = (step.output || '执行中断，未收到工具结果').replace(/^工具(执行)?失败[：:]\s*/, '')
  return toolLabel(step.name) + '失败。' + (reason.length > 220 ? reason.slice(0, 220) + '…' : reason)
}

export function actionUpdate(name: string, plan: string | undefined, first: boolean) {
  if (plan?.trim()) return plan.trim()
  return first ? '我先' + toolLabel(name) + '。' : ''
}

export function activity(name: string) {
  switch (name) {
    case 'list_directory': case 'list_files': case 'file_info': case 'read_file': case 'office_read':
    case 'recall_observation': return 'read'
    case 'memory_search': case 'mcp_list': case 'search_text': case 'web_search': case 'web_fetch': case 'rag_retrieve': case 'rerank': return 'search'
    case 'write_file': case 'edit_file': case 'make_directory': case 'office_edit': case 'office_create': case 'office_convert': return 'write'
    case 'run_command': return 'command'
    default: return 'other'
  }
}

interface ExecutionGroup {
  update?: string
  steps: AgentStep[]
  tools: ToolStep[]
}

// One group per visible update, regardless of tool type or number of calls.
export function executionGroups(steps: AgentStep[]) {
  const groups: ExecutionGroup[] = []
  let group: ExecutionGroup = { steps: [], tools: [] }
  let previousUpdate = -Infinity
  let count = 0
  for (const step of steps) {
    if (step.type === 'tool') {
      const hasPlan = step.plan && step.plan !== 'Agent'
      // Legacy turns stored a sentence before every tool.
      const update = hasPlan && count - previousUpdate >= 3 ? step.plan : undefined
      if (hasPlan) previousUpdate = count
      if (group.tools.length && update) {
        groups.push(group)
        group = { steps: [], tools: [] }
      }
      if (update) group.update = update
      group.tools.push(step)
      count++
    }
    group.steps.push(step)
  }
  if (group.tools.length) groups.push(group)
  return groups
}

function subject(step: ToolStep) {
  const basename = (value: unknown) => typeof value === 'string' ? value.split(/[\\/]/).at(-1) : ''
  try {
    const a = JSON.parse(step.input || '{}')
    if (step.name === 'run_command') {
      const script = Array.isArray(a.args) && a.args.find((v: unknown) =>
        typeof v === 'string' && !v.startsWith('-') && /\.(py|js|ts|sh|ps1|mjs)$/i.test(v))
      return basename(script || a.program)
    }
    if (a.query) return '“' + String(a.query).slice(0, 30) + '”'
    if (a.url) return new URL(a.url).hostname
    const file = basename(a.output ?? a.path)
    return file && !/^@\d+$|^\.$/.test(file) ? file : ''
  } catch { return '' }
}

export function groupSummary(group: ExecutionGroup): { kind: ReturnType<typeof activity>, title: string } {
  const last = group.tools.at(-1)!
  const kind = activity(last.name)
  const prefix = last.state === 'input-available' ? '正在' : last.state === 'output-available' ? '已' : ''
  const title = last.title?.trim().replace(/^(正在|已经|已)(?=\S)/, '')
  if (title) return { kind, title: prefix + title }
  // For old conversations and models without titles, summarize actual targets.
  // Never put full command lines, script bodies or absolute paths in the header.
  const recent = group.tools.filter(s => s === last || s.state === 'output-available')
  const subjects = [...new Set(recent.filter(s => activity(s.name) === kind).map(subject).filter(Boolean))]
  const target = subjects.slice(-2).join('、')
  if (target) {
    const verb = { read: '查看', write: '更新', command: '运行', search: '检索', other: toolLabel(last.name) }[kind]
    return { kind, title: prefix + verb + ' ' + target }
  }
  if (kind === 'command' && recent.length > 1 && recent.every(s => s.name === 'run_command'))
    return { kind, title: prefix + '执行 ' + recent.length + ' 条命令' }
  const previous = recent.slice(0, -1).reverse().find(s => s.title)
  return { kind, title: previous?.title ? previous.title + ' · ' + prefix + toolLabel(last.name) : prefix + toolLabel(last.name) }
}

export function commandPreview(step: ToolStep) {
  try {
    const { program, args = [], path } = JSON.parse(step.input ?? '')
    if (typeof program !== 'string' || !Array.isArray(args) || args.some(a => typeof a !== 'string')) return step.input
    const line = [program, ...args].map(arg => !arg || /[\s"']/.test(arg) ? JSON.stringify(arg) : arg).join(' ')
    return (path ? '目录 ' + path + '\n' : '') + '$ ' + line
  } catch { return step.input }
}
