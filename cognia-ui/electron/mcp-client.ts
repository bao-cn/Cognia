import { collectImage, type PluginImage } from './output-images.ts'
import { callback, registered } from './mcp-oauth.ts'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport, StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { auth, UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import { CallToolResultSchema, type Tool } from '@modelcontextprotocol/sdk/types.js'
import { diagramTransport } from './mcp-diagrams.ts'
import { dingTalkAddress, dingTalkOrigin, type Plugin } from '../src/lib/plugin-catalog.ts'

export interface Credentials {
  bearer?: string
  dingTalkUrl?: string
  expiresAt?: number
  client?: OAuthClientInformationMixed
  tokens?: OAuthTokens
  redirect?: string
  env?: Record<string, string>
}
export interface McpSession {
  tools: Tool[]
  call(name: string, args: Record<string, unknown>, images?: PluginImage[]): Promise<string>
  close(): Promise<void>
}

export function endpoint(input: string) {
  const url = URL.parse(input)
  if (!url || url.username || url.password || url.hash ||
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))))
    throw new Error('请使用 HTTPS 或本机回环 HTTP 地址，不能在地址中填写凭据')
  if (url.search) throw new Error('请使用不含查询参数的服务地址，令牌请单独填写')
  return url.href
}

// Only a user-initiated connect may start a browser sign-in. Background tasks
// can refresh tokens, but never pop a browser window or wait for interaction.
async function oauth(secret: Credentials, signal: AbortSignal, save: () => Promise<void>,
  launch?: (url: string) => Promise<void>) {
  let verifier = ''
  const listener = launch ? await callback(signal, launch, '/callback') : undefined
  if (listener) secret.redirect = listener.redirect
  const provider: OAuthClientProvider = {
    redirectUrl: secret.redirect,
    clientMetadata: { client_name:'Cognia', redirect_uris:[secret.redirect!], grant_types:['authorization_code','refresh_token'],
      response_types:['code'], token_endpoint_auth_method:'none' },
    state: () => listener?.state ?? crypto.randomUUID(),
    clientInformation: () => secret.client,
    saveClientInformation(value) { secret.client = value },
    tokens: () => secret.tokens,
    async saveTokens(value) { secret.tokens = value; await save() },
    saveCodeVerifier(value) { verifier = value },
    codeVerifier: () => verifier,
    invalidateCredentials(scope) {
      if (scope === 'tokens' || scope === 'all') delete secret.tokens
      if (scope === 'client' || scope === 'all') delete secret.client
      if (scope === 'verifier' || scope === 'all') verifier = ''
    },
    async redirectToAuthorization(url) {
      if (!listener) throw new UnauthorizedError()
      await listener.start(url)
    },
  }
  return { provider, close: () => listener?.close(), code: () => listener?.code() }
}

export function connectionError(error: unknown) {
  if (error instanceof UnauthorizedError || (error instanceof StreamableHTTPError && [401,403].includes(error.code ?? 0)))
    return '插件授权失败或已过期，请检查访问权限并重新连接'
  if (error instanceof StreamableHTTPError && error.code) return 'MCP 服务返回 HTTP ' + error.code
  if (error instanceof Error && /timed out|timeout|aborted/i.test(error.message)) return 'MCP 请求超时或已取消'
  return 'MCP 连接或调用失败，请检查地址、服务类型和授权配置'
}

export async function connectPlugin(plugin: Plugin, secret: Credentials, signal: AbortSignal,
  save: () => Promise<void>, launch?: (url: string) => Promise<void>, cwd?:string): Promise<McpSession> {
  signal.throwIfAborted()
  const gateway = plugin.auth === 'dingtalk' ? dingTalkAddress(secret.dingTalkUrl) : undefined
  const gatewayKey = gateway?.split('?key=')[1]
  const bearer = registered(plugin) ? secret.tokens?.access_token : secret.bearer
  const login = plugin.auth === 'oauth' && !registered(plugin) ? await oauth(secret, signal, save, launch) : undefined
  const client = new Client({name:'Cognia', version:'1.0.0'})
  let http: StreamableHTTPClientTransport | undefined
  let closed = false
  async function close() {
    if (closed) return
    closed = true
    signal.removeEventListener('abort', close)
    if (http?.sessionId && !signal.aborted) await http.terminateSession().catch(() => {})
    await client.close().catch(() => {})
  }
  signal.addEventListener('abort', close, { once:true })
  const checkedFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.username || url.password || url.protocol !== 'https:' && url.origin !== new URL(plugin.url!).origin) throw new Error('非法授权地址')
    const signals = [signal, AbortSignal.timeout(init?.method === 'DELETE' ? 2000 : 65000)]
    if (init?.signal) signals.push(init.signal)
    // Keep the signed address out of the SDK, plugin metadata and approval history.
    if (gateway && url.href !== dingTalkOrigin + '/') throw new Error('钉钉服务地址无效')
    const response = await fetch(gateway ?? input, {...init, redirect:gateway ? 'error' : init?.redirect, signal:AbortSignal.any(signals)})
    if (Number(response.headers.get('content-length')) > 8 * 1024 * 1024) {
      await response.body?.cancel()
      throw new Error('MCP 响应过大')
    }
    return response
  }
  try {
    // Presets always require authorization, even when initialize is public.
    // Start before MCP initialization so there is no connection timeout during consent.
    if (login && launch && ['notion','linear','jira','feishu'].includes(plugin.id)) {
      const options = {serverUrl:plugin.url!, fetchFn:checkedFetch}
      if (await auth(login.provider,options) === 'REDIRECT') {
        const code = await login.code()
        if (!code || await auth(login.provider,{...options,authorizationCode:code}) !== 'AUTHORIZED')
          throw new UnauthorizedError()
      }
    }
    const connect = async () => {
      const transport = plugin.transport === 'local' ? await diagramTransport(plugin.id)
        : plugin.transport === 'stdio' ? new StdioClientTransport({command:plugin.command!, args:plugin.args,
          cwd, env:secret.env, stderr:'ignore', maxBufferSize:4 * 1024 * 1024})
        : http = new StreamableHTTPClientTransport(new URL(endpoint(plugin.url!)), {
          authProvider:login?.provider,
          requestInit:bearer ? { headers:{ Authorization:'Bearer ' + bearer }, redirect:'error' } : undefined,
          fetch:checkedFetch,
        })
      await client.connect(transport, { timeout:20000, signal })
    }
    try { await connect() }
    catch (error) {
      const code = login?.code()
      if (!code || !http || !(error instanceof UnauthorizedError)) throw error
      await http.finishAuth(await code)
      await client.close()
      await connect()
    }
    const tools: Tool[] = []
    let cursor: string | undefined
    let pages = 0
    do {
      const page = await client.listTools({cursor}, { timeout:15000, signal })
      if (gatewayKey && JSON.stringify(page.tools).includes(gatewayKey)) throw new Error('钉钉工具描述包含连接密钥')
      tools.push(...page.tools)
      cursor = page.nextCursor
      if (++pages > 32 || tools.length > 1000) throw new Error('工具目录过大')
    } while (cursor)
    return {
      tools, close,
      async call(name, args, images) {
        if (!tools.some(tool => tool.name === name)) throw new Error('该插件没有此工具，请重新查询')
        const result = CallToolResultSchema.parse(await client.callTool({name, arguments:args}, CallToolResultSchema, { signal, timeout:60000 }))
        const attachment = (mime:string, data:string) => {
          const name = images && !result.isError ? collectImage(images,mime,data) : undefined
          return name ? {type:'image', name} : {type:'image', omitted:true}
        }
        // Some servers mirror the same image in text, structuredContent and a binary block.
        // Replace it before clipping or forwarding tool observations to the model.
        const inlineImages = (text:string) => text.replace(/data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/]+=*)/gi,
          (_,mime,data) => {
            const image = attachment(mime,data)
            return image.name ? './' + image.name : '[image omitted]'
          })
        const content = result.content.map(item => {
          if (item.type === 'image') return attachment(item.mimeType,item.data)
          if (item.type === 'text') return inlineImages(item.text)
          if (item.type === 'resource') {
            const resource = item.resource
            if (resource.mimeType?.startsWith('image/')) {
              if ('blob' in resource) return attachment(resource.mimeType,resource.blob)
              if (resource.mimeType.startsWith('image/svg+xml'))
                return attachment(resource.mimeType,Buffer.from(resource.text).toString('base64'))
            }
            if ('text' in resource) return inlineImages(resource.text)
          }
          if (item.type === 'resource_link') return { name:item.name, uri:inlineImages(item.uri) }
          return { type:item.type, omitted:true }
        })
        const structuredContent = result.structuredContent
        let text = JSON.stringify({content, structuredContent}, (_,value) => {
          if (typeof value === 'string') return inlineImages(value)
          if (typeof value?.mimeType === 'string' && value.mimeType.startsWith('image/')) {
            const data = value.data ?? value.blob
            if (typeof data === 'string') return attachment(value.mimeType,data)
          }
          return value
        })
        for (const key of [gateway, gatewayKey, secret.bearer, secret.tokens?.access_token, secret.tokens?.refresh_token, ...Object.values(secret.env ?? {})])
          if (key) text = text.replaceAll(key, '[已隐藏]')
        return (result.isError ? '工具失败：' : '') + text.slice(0, 256000)
      },
    }
  } catch (error) {
    await close()
    throw new Error(connectionError(error))
  } finally { login?.close() }
}
