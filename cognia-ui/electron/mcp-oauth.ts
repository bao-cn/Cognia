import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { presets, type Plugin } from '../src/lib/plugin-catalog.ts'
import type { Credentials } from './mcp-client.ts'

type Launch = (url:string) => Promise<void>
export async function callback(signal:AbortSignal, launch:Launch, path:string) {
  signal.throwIfAborted()
  const state = (path === '/' ? 'mcp-' : '') + randomUUID()
  const server = createServer()
  const done = Promise.withResolvers<string>()
  void done.promise.catch(() => {})
  let redirected = false
  const close = () => {
    server.close()
    server.closeAllConnections()
    signal.removeEventListener('abort', abort)
  }
  function abort() { done.reject(new Error('授权已取消')); close() }
  server.listen(0, '127.0.0.1')
  try { await once(server, 'listening', { signal }) } catch (error) { close(); throw error }
  const address = server.address()
  if (!address || typeof address === 'string') { close(); throw new Error('无法启动本机授权回调') }
  const host = '127.0.0.1:' + address.port
  const redirect = 'http://' + host + path
  let consumed = false
  server.on('request', (req,res) => {
    const url = URL.parse(req.url ?? '',redirect)
    if (req.method !== 'GET' || req.headers.host !== host || url?.origin !== 'http://' + host || url.pathname !== path
      || url.searchParams.get('state') !== state || !redirected || consumed) {
      res.writeHead(400).end()
      return
    }
    consumed = true
    const code = url.searchParams.has('error') ? null : url.searchParams.get('code')
    res.writeHead(200, { 'Content-Type':'text/plain; charset=utf-8', 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer' })
      .end(code ? '已收到授权，请返回 Cognia。' : '授权未完成，请返回 Cognia。')
    if (code) done.resolve(code)
    else done.reject(new Error('未获得授权'))
  })
  signal.addEventListener('abort',abort,{once:true})
  return {state, redirect, port:address.port, close, code:()=>redirected ? done.promise : undefined,
    async start(url:URL) {
      signal.throwIfAborted()
      if (redirected || url.protocol !== 'https:' || url.username || url.password) throw new Error('授权地址无效')
      redirected = true
      await launch(url.href)
    }}
}

type Start = {port:number, state:string}
type Grant = (Start & {code:string, verifier:string}) | {refreshToken:string}
interface Registration {clientId:string, tenant?:string, scope:string, redirectUri?:string}
interface Tokens {accessToken:string, refreshToken?:string, expiresIn?:number}
export interface Broker {
  registration(id:string, signal:AbortSignal, start:Start):Promise<Registration>
  exchange(id:string, signal:AbortSignal, grant:Grant):Promise<Tokens>
}

export function oauthBroker(api:URL, token:string):Broker {
  async function request(id:string, signal:AbortSignal, grant:Grant | Start, path = '') {
    if (api.protocol !== 'https:' && !['localhost','127.0.0.1','[::1]'].includes(api.hostname))
      throw new Error('插件 OAuth 需要 HTTPS 或本机后端')
    const response = await fetch(api.href.replace(/\/$/,'') + '/chat/tools/oauth/' + encodeURIComponent(id) + path, {
      method:'POST', headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'},
      body:JSON.stringify(grant), redirect:'error', cache:'no-store',
      signal:AbortSignal.any([signal,AbortSignal.timeout(25000)]),
    })
    const result = await response.json()
    if (!response.ok || result.code !== 0 || !result.data)
      throw new Error(result.message || '授权服务不可用，请联系站点管理员')
    return result.data
  }
  return { registration:(id,signal,start)=>request(id,signal,start,'/start'), exchange:request }
}

export function registered(plugin: Plugin) {
  return plugin.auth === 'oauth' && ['github','drive','onedrive'].includes(plugin.id)
}

// The browser callback and verifier stay in the main process. Only Cognia's
// authenticated backend talks to the fixed provider token endpoints.
export async function authorize(plugin:Plugin, secret:Credentials, signal:AbortSignal, broker?:Broker, launch?:Launch) {
  const {id} = plugin
  if (!registered(plugin) || !broker) throw new Error('请更新客户端及后端以使用插件授权')
  const preset = presets.find(p=>p.id===id)!
  let tokens:Tokens
  if (launch) {
    const listener = await callback(signal,launch,'/')
    try {
      const {port,state} = listener
      const {clientId,tenant,scope,redirectUri} = await broker.registration(id,signal,{port,state})
      if (id === 'onedrive' && !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(tenant ?? ''))
        throw new Error('请联系管理员检查 OneDrive 租户配置')
      plugin.url = preset.url!.replace('{tenantId}',tenant ?? '')
      const url = new URL(id === 'github' ? 'https://github.com/login/oauth/authorize'
        : id === 'drive' ? 'https://accounts.google.com/o/oauth2/v2/auth'
        : 'https://login.microsoftonline.com/' + tenant + '/oauth2/v2.0/authorize')
      const verifier = randomBytes(48).toString('base64url')
      url.search = new URLSearchParams({
        client_id:clientId, redirect_uri:redirectUri || listener.redirect, response_type:'code', state, scope,
        code_challenge:createHash('sha256').update(verifier).digest('base64url'), code_challenge_method:'S256',
        ...(id==='drive' ? {access_type:'offline',prompt:'consent'} : {}),
      }).toString()
      await listener.start(url)
      tokens = await broker.exchange(id,signal,{code:await listener.code()!,verifier,port,state})
    } finally { listener.close() }
  } else {
    if (secret.tokens && (!secret.expiresAt || secret.expiresAt > Date.now() + 60000)) return false
    if (!secret.tokens?.refresh_token) throw new Error('插件授权已过期，请重新连接')
    tokens = await broker.exchange(id,signal,{refreshToken:secret.tokens.refresh_token})
  }
  if (!tokens.accessToken) throw new Error('授权失败，请重新连接')
  secret.tokens = {access_token:tokens.accessToken, token_type:'Bearer',
    refresh_token:tokens.refreshToken || secret.tokens?.refresh_token}
  secret.expiresAt = tokens.expiresIn ? Date.now() + tokens.expiresIn * 1000 : undefined
  return true
}
