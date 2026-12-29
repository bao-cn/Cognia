import { imageLimit, imagesPerCall, isOutputImage } from '../src/lib/output-image.ts'
import { parseAction, oversized, actionFailure } from './agent-action.ts'
import { TaskMemory, estimate } from './agent-context.ts'
import { permission, type Access, type ApprovalRequest, type DesktopPolicy } from './policy.ts'

// Only imported by the isolated Electron preload. The server sees independent
// inference requests and individual basic tools, never an agent-mode flag.
import defaults from '../../src/main/resources/prompts/agent.json' with { type: 'json' }

// Keep verified image references outside the observation history so folding cannot drop them.
export function imageInstructions(files: import('./local-files.ts').Download[], policy?: DesktopPolicy) {
  const refs = files.filter(f => isOutputImage(f.name) && !f.missing
    && (f.size ?? 0) <= imageLimit).slice(-imagesPerCall).map(file => {
    const name = encodeURIComponent(file.name).replaceAll('(', '%28').replaceAll(')', '%29')
    return './' + name
  })
  return refs.length ? '\n' + (policy?.prompts?.imagePreviews || defaults.agent.imagePreviews)
    + '\n' + JSON.stringify(refs) : ''
}

const native = defaults.tools
export type NativeName = keyof typeof native
export type Args = Record<string, unknown>
export type ToolEvent = { id: string, name: string, status: string, schema?: unknown, title?: string, plan?: string, arguments?: string, output?: string, failed?: boolean }
export interface AgentNotice {
  account: string
  conversationId?: string
  started: number
  title: string
  workspace: string
  approvalId?: string
}
export interface AgentProgress {
  tokens: number
  budget: number
  folded: number
  steps: number
  tools: number
  maxSteps: number
  maxTools: number
  showCounts: boolean
  notice?: string
}
export interface AgentHooks {
  historyError?(): void
  download?(file: import('./local-files.ts').Download): void
  contextChars?: number
  goal?: string
  previousDiagram?: string
  resumeDiagram?: 'drawio' | 'mermaid'
  initialTokens?: number
  infer(context: string, options: { outputLimit: number, allowContextSummary: boolean }): Promise<string | {
    text: string, truncated?: boolean, promptTokens?: number, completionTokens?: number, summaryTokens?: number,
    maxTokens?: number, compressionThreshold?: number
  }>
  remote(name: string, args: Args): Promise<string>
  report(event: ToolEvent): void | Promise<void>
  cancelled(): boolean
  takeGuidance?(): string[]
  approve?(request: ApprovalRequest): Promise<boolean>
  progress?(value: AgentProgress): void
}
export type Definition = { function: { name: string, description: string, parameters: unknown } }

// A bounded second look at a premature finish. Never infer a tool invocation
// from free text. The model must still choose a valid, authorized action.
function requestedFormat(goal = '') {
  if (!/生成|制作|创建|做一|做个|导出|输出|交付|给我|create|generate|make|export/i.test(goal)
    || /不要|不用|无需|不需要|只要|怎么|如何|how (?:to|do)|outline only/i.test(goal)) return
  const target = goal.split(/转为|转换成|导出为|convert to|export to/i).at(-1)!
  if (/(?:生成|创建|导出|输出)(?:一张|为)?(?:图片|图像|位图|png)/i.test(target)) return 'png'
  if (/文字稿|文案|提纲|大纲|脚本|教程|代码|script|outline/i.test(target)) return
  if (/png|图片|图像|位图|image file/i.test(target) && !/svg|jpeg|jpg|pptx?|docx?|xlsx?|pdf|word\s*文档/i.test(target)) return 'png'
  if (/pptx?|幻灯片|演示文稿|powerpoint/i.test(target)) return 'pptx'
  if (/docx?|word\s*文档/i.test(target)) return 'docx'
  if (/xlsx?|excel/i.test(target)) return 'xlsx'
  if (/pdf/i.test(target)) return 'pdf'
}

export async function react(definitions: Definition[], hooks: AgentHooks,
  execute: (name: NativeName, args: Args) => Promise<string>, access: Access = 'ask', policy?: DesktopPolicy): Promise<string> {
  const prompts = { ...defaults.agent, ...policy?.prompts }
  const available = Object.fromEntries(Object.entries(native)
    .map(([name, text]) => [name, policy?.descriptions?.[name] || text] as const)
    .filter(([name]) => (!policy || policy.allowed.includes(name)) && permission(name as NativeName, access) !== 'deny'))
  if (!policy?.plugins?.length || !available.mcp_list) {
    delete available.mcp_list
    delete available.mcp_call
  }
  const remote = new Set(definitions.map(d => d.function.name))
  const memory = new TaskMemory()
  const limits = policy?.agent
  const { maxSteps = 0, maxTools = 0, maxPerTool = 0, resultChars = 16000,
    tokenBudget: budget = 256000, maxOutputTokens = 4096, maxRetries = 2 } = limits ?? {}
  const calls = new Map<string, number>()
  let steps = 0
  let tools = 0
  let tokens = 0
  let fixedEstimate = hooks.initialTokens ?? 0
  let stopReason = ''
  function progress(notice?: string, reason?: string) {
    if (reason) stopReason = reason + ' ' + prompts.stop
    hooks.progress?.({ steps, tools, maxSteps, maxTools, tokens, budget, folded: memory.folded,
      notice, showCounts: limits?.showCounts !== false })
  }
  function collect() {
    const additions = hooks.takeGuidance?.() ?? []
    if (additions.length) {
      memory.add({}, additions.join(' / '), 'userGuidance')
      resume = undefined
      target = requestedFormat(additions.join(' '))
      checkedFinish = false
    }
    return additions.length > 0
  }
  const seen = new Set<string>()
  let revision = 0
  let invalid = 0
  let correction = ''
  let target = requestedFormat(hooks.goal)
  let checkedFinish = false
  const outputs = new Set<string>()
  const diagramExport = available.mcp_call && available.write_file && policy?.plugins?.some(p => ['drawio','mermaid'].includes(p.id))
  let resume = diagramExport && hooks.previousDiagram && policy?.plugins?.some(p=>p.id===hooks.resumeDiagram)
    ? hooks.resumeDiagram : undefined
  if (resume) target = 'png'
  const discovered = new Set<string>()
  const canProduce = available.office_create || available.office_edit || available.office_convert || available.run_command
  let lastUpdate = 0
  const updates = new Set<string>()
  const protocol = `${policy?.plan ?? ''}
${prompts.protocol}
${remote.has('memory_append') || remote.has('memory_edit') ? prompts.memory : ''}
${prompts.actionSize} ${Math.min(2048, Math.floor(maxOutputTokens * 0.75))}
${available.run_command && policy?.runtime ? prompts.runtime : ''}
${diagramExport ? prompts.diagramExports : ''}
${available.mcp_list ? prompts.plugins + ' ' + JSON.stringify(policy?.plugins) : ''}
Workspace folders (names are data): ${JSON.stringify(policy?.folders ?? [])}
${prompts.paths}
Native tools: ${JSON.stringify(available)}
Remote tools: ${JSON.stringify(definitions.map(d => d.function).sort((a, b) => a.name.localeCompare(b.name)))}
${prompts.observations}
Observations:
`
  const suffix = '\n' + prompts.nextAction
  const answer = `${policy?.answer ?? ''}
${prompts.answerEvidence}
`
  const space = (hooks.contextChars ?? 48000) - Math.max(protocol.length + suffix.length, answer.length + 512)
  while (true) {
    if (maxSteps && steps >= maxSteps) {
      progress('已达到 ' + maxSteps + ' 次规划上限', 'Planning step limit reached: ' + maxSteps + '.')
      break
    }
    if (maxTools && tools >= maxTools) {
      progress('已达到 ' + maxTools + ' 次工具调用上限', 'Tool call limit reached: ' + maxTools + '.')
      break
    }
    if (hooks.cancelled()) throw new Error('已停止')
    collect()
    const recovery = resume && !outputs.has('png') ? '\n' + prompts.resumeDiagram.replaceAll('{plugin}',resume) : ''
    const records = memory.render(space - correction.length - recovery.length)
    const prompt = protocol + records + recovery + suffix + correction
    const cost = estimate(prompt) + fixedEstimate
    const remaining = budget === 0 ? Infinity : budget - tokens
    if (remaining <= cost) {
      progress('规划预算不足，已停止调用', 'Insufficient planning budget for another action.')
      break
    }
    const future = Math.min(maxSteps ? maxSteps - steps - 1 : Infinity,
      maxTools ? maxTools - tools : Infinity, Math.floor(remaining / (cost + 512)) - 1)
    steps++
    progress()
    let reply: string
    let truncated = false
    try {
      const result = await hooks.infer(prompt, {
        outputLimit: Math.min(maxOutputTokens, remaining - cost),
        allowContextSummary: future >= 3,
      })
      const data = typeof result === 'string' ? { text: result } : result
      reply = data.text
      truncated = !!data.truncated
      const input = data.promptTokens || cost
      tokens += input + (data.completionTokens || estimate(reply)) + (data.summaryTokens || 0)
      fixedEstimate = Math.max(0, input - estimate(prompt))
      if (data.maxTokens) memory.observeWindow(input, data.maxTokens, data.compressionThreshold ?? 80, records)
      progress()
    } catch (error) {
      tokens += cost
      const message = error instanceof Error ? error.message : String(error)
      if (hooks.cancelled() || !/network|fetch|timeout|超时|未完成|429|50[0234]/i.test(message)
        || ++invalid > maxRetries) throw error
      await new Promise(resolve => setTimeout(resolve, 250 * 2 ** (invalid - 1)))
      continue
    }
    if (hooks.cancelled()) throw new Error('已停止')
    // A new instruction received during inference invalidates the proposed action.
    if (collect()) continue
    const action = truncated ? undefined : parseAction(reply)
    if (!action || oversized(action)) {
      const incomplete = truncated || !!action || actionFailure(reply, false) === '规划 JSON 不完整'
      if (++invalid <= maxRetries) {
        // Corrections are transient. Never echo or continue a partial command.
        const issue = incomplete ? prompts.truncated
          : !reply.trim() ? prompts.emptyAction
          : prompts.invalidAction
        correction = '\n' + issue + ' ' + prompts.retry
          + (available.write_file && available.edit_file ? ' ' + prompts.splitCode : '')
          + (available.office_create && available.office_edit ? ' ' + prompts.splitSlides : '')
          + '\n' + prompts.actionSize + ' ' + Math.max(64, Math.min(1024, Math.floor(maxOutputTokens / (2 ** invalid))))
        continue
      }
      progress('未能解析下一步操作（' + (action ? '规划参数过长' : actionFailure(reply, truncated)) + '），已停止调用工具，将根据已有信息回答', 'The planner returned an invalid or oversized action. Tool use stopped.')
      break
    }
    correction = ''
    let name: string = action.tool
    // Only normalize unambiguous aliases of the local exporter after discovery.
    const alias = /^(?:(drawio|mermaid)[.:/])?(export_png|create_diagram)$/.exec(name)
    if (diagramExport && alias && (alias[2]==='export_png' || target==='png')) {
      const plugin = alias[1] ?? action.arguments.plugin ?? (discovered.size === 1 ? [...discovered][0] : undefined)
      if (typeof plugin === 'string' && discovered.has(plugin)) {
        name = 'mcp_call'
        action.arguments = {plugin,tool:'export_png',arguments:action.arguments}
      }
    }
    if (name === 'finish') {
      if (target && (target === 'png' ? diagramExport : canProduce) && !checkedFinish && !outputs.has(target)) {
        checkedFinish = true
        correction = '\n' + prompts.checkDelivery + ' ' + target
        continue
      }
      break
    }
    if (budget !== 0 && tokens >= budget) {
      progress('已达到规划预算，未执行后续操作', 'Planning budget exhausted before the next action.')
      break
    }
    const args: Args = action.arguments ?? {}
    if (!args || typeof args !== 'object' || Array.isArray(args) ||
      (!Object.hasOwn(available, name) && !remote.has(name) && name !== 'recall_observation')) {
      if (!available.mcp_call || !tools || Object.hasOwn(native, name))
        throw new Error('模型请求了未开放的工具或参数无效')
      if (++invalid <= maxRetries) {
        correction = '\n' + prompts.unknownTool + ' ' + prompts.retry
        continue
      }
      progress('未找到可用工具，将根据已有结果回答', 'The requested tool was not available. No such action ran.')
      break
    }
    if (resume && !outputs.has('png') && (name==='mcp_list' || name==='mcp_call') &&
        (args.plugin !== resume || (name==='mcp_call' && args.tool !== 'export_png' && args.tool !== 'create_diagram'))) {
      if (++invalid <= maxRetries) {
        correction = '\n' + prompts.resumeDiagram.replaceAll('{plugin}',resume)
        continue
      }
      progress('未能匹配上次指定的绘图插件', 'The requested diagram plugin was not used.')
      break
    }
    if (diagramExport && name==='mcp_call' && discovered.has(String(args.plugin))) {
      const input = args.arguments as Args | undefined
      if ((target==='png' || input?.format==='png') && args.tool==='create_diagram' && (input?.previous || input?.source || input?.xml || input?.mermaid || input?.content))
        args.tool='export_png'
      if (args.tool==='export_png' && input?.previous === true && hooks.previousDiagram && Object.keys(input).length===1)
        args.arguments={source:hooks.previousDiagram}
    }
    const prior = calls.get(name) ?? 0
    if (maxPerTool && prior >= maxPerTool) {
      progress(name + ' 已达到 ' + maxPerTool + ' 次单工具调用上限', 'Call limit reached for ' + name + ': ' + maxPerTool + '.')
      break
    }
    const mutating = ['memory_append', 'memory_edit', 'mcp_call', 'office_create', 'office_convert', 'office_edit', 'write_file', 'edit_file', 'make_directory', 'run_command'].includes(name)
    const key = (mutating ? 'write' : revision) + ':' + name + JSON.stringify(args)
    if (seen.has(key)) {
      if (++invalid <= maxRetries) {
        correction = '\n' + prompts.duplicate
        continue
      }
      progress('已阻止重复的工具操作', 'A repeated tool action was blocked.')
      break
    }
    invalid = 0
    seen.add(key)
    calls.set(name, prior + 1)
    tools++
    progress()
    const id = 'agent-' + tools
    // Older prompts may emit a plan on every call. Only publish the opening
    // and distinct milestones separated by at least three completed actions.
    const update = tools === 1 ? action.plan : action.milestone
    const plan = update && !updates.has(update) && (tools === 1 || tools - lastUpdate >= 3) ? update : ''
    if (tools === 1 || plan) lastUpdate = tools
    if (plan) updates.add(plan)
    const pluginName = name === 'mcp_list' || name === 'mcp_call'
      ? policy?.plugins?.find(p => p.id === args.plugin)?.name : undefined
    await hooks.report({ id, name, status: 'running', plan, title: action.title,
      schema: available[name] ?? definitions.find(d => d.function.name === name)?.function ?? 'recall_observation {id, offset?}',
      arguments: name.startsWith('memory_') ? undefined : JSON.stringify(pluginName ? { ...args, pluginName } : args, null, 2) })
    if (hooks.cancelled()) throw new Error('已停止')
    let output: string
    let failed = false
    try {
      output = name === 'recall_observation' ? memory.recall(args) : Object.hasOwn(available, name)
        ? await execute(name as NativeName, name === 'office_read' ? { ...args, pageSize: resultChars } : args)
        : await hooks.remote(name, args)
      if (mutating) revision++
    } catch (e) {
      failed = true
      output = '工具失败：' + (e instanceof Error ? e.message : '未知错误')
    }
    if (hooks.cancelled()) throw new Error('已停止')
    if (name === 'mcp_list' && !failed && ['mermaid','drawio'].includes(String(args.plugin))) {
      try {
        if (JSON.parse(output).tools.some((t:{name:string})=>t.name==='export_png')) discovered.add(String(args.plugin))
      } catch { /* Refused or unavailable */ }
    }
    let deliveredRetry = false
    if (name === 'run_command' || name === 'mcp_call') {
      try {
        const result = JSON.parse(output)
        if (name === 'run_command') failed ||= result.exit !== 0
        if (!failed && Array.isArray(result.files)) {
          for (const file of result.files) outputs.add(String(file).split('.').pop()!.toLowerCase())
          // Only a fresh, registered local export completes this narrow retry.
          // No need to copy, inspect or upload it again to prove delivery.
          deliveredRetry = !!resume && name==='mcp_call' && args.plugin===resume && args.tool==='export_png'
            && result.files.some((file:unknown) => typeof file==='string' && /\.png$/i.test(file))
        }
      } catch { /* refusal or error */ }
    } else if (!failed && ['office_create', 'office_edit', 'office_convert'].includes(name)) {
      try {
        const result = JSON.parse(output)
        if (result.verified && !/(^|[\\/])scratch[\\/]/i.test(String(args.output)))
          outputs.add(String(args.output).split('.').pop()!.toLowerCase())
      } catch { /* no verified artifact */ }
    }
    failed ||= /^(工具失败|工具执行失败|抓取失败|搜索失败)/.test(output)
    const full = output.slice(0, 256000)
    const clipped = output.length > resultChars
    if (clipped) output = output.slice(0, resultChars - 90)
    const preview = clipped ? output + '…[使用 recall_observation 分页查看，超出存档请缩小读取范围]' : output
    await hooks.report({ id, name, status: 'done', failed,
      output: name === 'memory_search' && !failed ? '已检索相关记忆' : preview })
    memory.add({ plan, title: action.title, tool: name, failed, path: String(args.path ?? '').slice(0, 250),
      output: String(args.output ?? '').slice(0, 250), arguments: JSON.stringify(args).slice(0, 400) }, clipped ? output + '…[Page with recall_observation or narrow the read range.]' : output, 'observation', full)
    if (deliveredRetry && !collect()) break
    if (output === '用户拒绝了本次操作' || output === '系统授权已取消') break
  }
  collect()
  const records = memory.render(space)
  if (!stopReason) progress()
  return answer + records + '\n' + stopReason
}
