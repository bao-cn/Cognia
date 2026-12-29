import { deflateRawSync } from 'node:zlib'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

// PlantUML's URL format uses a non-standard base64 alphabet over raw DEFLATE.
function plantLink(source: string) {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_'
  const bytes = deflateRawSync(Buffer.from(source))
  let encoded = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = bytes[i]! << 16 | (bytes[i + 1] ?? 0) << 8 | (bytes[i + 2] ?? 0)
    for (const shift of [18, 12, 6, 0]) encoded += alphabet[(n >> shift) & 63]
  }
  return 'https://www.plantuml.com/plantuml/svg/' + encoded
}

export async function diagramTransport(id: string) {
  if (id !== 'mermaid' && id !== 'plantuml') throw new Error('未知内置插件')
  const [client, peer] = InMemoryTransport.createLinkedPair()
  const server = new Server({ name:id, version:'1.0.0' }, { capabilities: { tools: {} } })
  const mermaid = id === 'mermaid'
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{
    name:'create_diagram', description: mermaid ? 'Return a Mermaid Markdown diagram from raw source for inline display.'
      : 'Package PlantUML source for editing. Only request a public preview link if the user explicitly asks for one.',
    inputSchema:{ type:'object', properties: { source: { type:'string', maxLength:12000 },
      ...(mermaid ? {} : { previewLink: {type:'boolean', default:false} }) }, required:['source'], additionalProperties:false },
  }] }))
  server.setRequestHandler(CallToolRequestSchema, async ({params}) => {
    const args = params.arguments
    if (params.name !== 'create_diagram' || typeof args?.source !== 'string' || !args.source.trim()
      || args.source.length > 12000 || /\x60{3}|\0/.test(args.source)) throw new Error('请提供不带代码围栏的图表源码')
    let source = args.source.trim()
    if (!mermaid && !source.startsWith('@start')) source = '@startuml\n' + source + '\n@enduml'
    const markdown = ['\x60\x60\x60' + id, source, '\x60\x60\x60'].join('\n')
    const link = !mermaid && args.previewLink === true
      ? '\n打开此链接会将源码发送到 PlantUML 公共服务：' + plantLink(source) : ''
    return { content:[{ type:'text', text:markdown + link }] }
  })
  await server.connect(peer)
  return client
}
