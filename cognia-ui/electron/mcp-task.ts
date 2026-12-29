import { isOutputImage } from '../src/lib/output-image.ts'
import { collectImage, type PluginImage } from './output-images.ts'
import { commandOutputs } from './command-outputs.ts'
import type { Broker } from './mcp-oauth.ts'
import { connectionError, type McpSession } from './mcp-client.ts'
import type { PluginStore } from './mcp-store.ts'
import type { ApprovalMode, ApprovalRequest } from './policy.ts'
import type { Args } from './agent.ts'

export type RenderDiagram = (engine:'drawio'|'mermaid', source:string, signal:AbortSignal)=>Promise<Buffer>
const exportTool = {
  name:'export_png', description:'Create diagram and export PNG image offline for Word. Pass source as a complete uncompressed draw.io mxGraphModel XML or Mermaid (erDiagram supported). Returns a PNG file card and Markdown preview.',
  inputSchema:{type:'object', properties:{source:{type:'string', maxLength:96000},
    previous:{const:true,description:'Reuse the most recent diagram code block in this conversation only.'}},
    oneOf:[{required:['source']},{required:['previous']}],additionalProperties:false},
}

export function pluginTask(store:PluginStore, ids:string[], signal:AbortSignal, cwd?:string, render?:RenderDiagram) {
  const discovered = new Set<string>()
  const sources = store.snapshot(ids)
  const sessions = new Map<string,McpSession>()
  return async (name:string, args:Args, check:(stdio:boolean)=>Promise<ApprovalMode>,
    approve:(request:Omit<ApprovalRequest,'id'>)=>Promise<boolean>, broker?:Broker, output?:{images:PluginImage[], paths:string[]}) => {
    const id = String(args.plugin)
    const plugin = sources.plugin(id)
    const stdio = plugin.transport === 'stdio'
    const call = name === 'mcp_call'
    const mode = await check(stdio)
    let session = sessions.get(id)
    const tool = String(args.tool ?? '')
    const params = args.arguments ?? {}
    if (typeof params !== 'object' || Array.isArray(params)) throw new Error('插件参数必须为 JSON 对象')
    const query = String(args.query ?? '').trim().toLowerCase()
    const offset = Number(args.offset ?? 0)
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('无效的分页位置')
    const canRender = !!render && (id === 'drawio' || id === 'mermaid')
    // Export is a local extension to the built-in plugins. Discovering it or
    // rendering an existing diagram never sends its contents to the MCP host.
    if (canRender && !call && (tool === 'export_png' || (!tool && /png|图片|导出|export|image/.test(query)))) {
      discovered.add(id)
      return JSON.stringify({total:1,tools:offset ? [] : [exportTool],nextOffset:null})
    }
    if (canRender && call && tool === 'export_png') {
      if (!discovered.has(id)) throw new Error('请先调用 mcp_list 查询 export_png')
      const input = params as Args
      const source = String(input.source ?? input.xml ?? input.mermaid ?? input.content ?? '').trim()
      if (!output || !source || source.length > 96000) throw new Error('请提供完整的图表源码，最长 96000 字符')
      const engine = id === 'drawio' ? 'drawio' : 'mermaid'
      if (engine==='mermaid' && source.startsWith('<')) throw new Error('Mermaid 插件需要 Mermaid 源码')
      signal.throwIfAborted()
      const png = await render(engine,source,signal)
      signal.throwIfAborted()
      sources.plugin(id)
      const file = collectImage(output.images, 'image/png', png.toString('base64'))
      if (!file) throw new Error('无法生成有效 PNG，请缩小图表')
      return JSON.stringify({engine,format:'png',name:file})
    }
    if (call && !session?.tools.some(item=>item.name===tool)) throw new Error('请先调用 mcp_list 查询插件工具和参数')
    const start = stdio && !session
    if (plugin.transport !== 'local' && (start || (mode !== 'full' && (call || !session && mode === 'ask')))) {
      const allowed = await approve({
        name, paths:[plugin.name, plugin.url ?? plugin.command!, ...(start && cwd ? [cwd] : [])],
        reason:start ? '将以当前系统用户身份启动本机 MCP 进程，它可访问本机文件和网络。'
          : call ? '将向插件发送以下参数，操作可能修改外部数据。' : '将连接此服务并获取工具列表。',
        details:JSON.stringify(start ? {command:plugin.command,args:plugin.args} : call ? {tool,arguments:params} : {method:'tools/list'},null,2),
      })
      if (!allowed) return '用户拒绝了本次操作'
      await check(stdio)
    }
    signal.throwIfAborted()
    sources.plugin(id)
    if (!session) {
      session = await sources.connect(id,signal,cwd,broker)
      sessions.set(id,session)
    }
    if (call) {
      const monitor = stdio && cwd && output ? await commandOutputs([cwd],cwd,[]) : undefined
      try {
        const text = await session.call(tool,params as Args,output?.images)
        if (monitor && output && !text.startsWith('工具失败'))
          output.paths.push(...(await monitor.collect()).filter(isOutputImage))
        return text
      }
      catch (error) { throw new Error(connectionError(error)) }
      finally { monitor?.close() }
    }
    const catalog = canRender ? [exportTool,...session.tools.filter(item=>item.name!==exportTool.name)] : session.tools
    if (canRender) discovered.add(id)
    const terms = query.split(/[\s_-]+/)
    const matches = catalog.filter(t => tool ? t.name === tool
      : terms.every(term => (t.name + ' ' + (t.description ?? '')).toLowerCase().includes(term)))
    const tools = matches.slice(offset,offset + 15).map(t => ({name:t.name, description:t.description?.slice(0,tool ? 1500 : 240),
      inputSchema:tool ? t.inputSchema : undefined}))
    return JSON.stringify({total:matches.length,tools,nextOffset:offset+tools.length<matches.length ? offset+tools.length : null})
  }
}
