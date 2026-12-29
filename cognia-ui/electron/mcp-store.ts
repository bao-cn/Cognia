import { authorize, registered, type Broker } from './mcp-oauth.ts'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { dingTalkAddress, dingTalkOrigin, presets, type Plugin, type PluginAction, type PluginInput } from '../src/lib/plugin-catalog.ts'
import { connectPlugin, endpoint, type Credentials } from './mcp-client.ts'

export interface Vault {
  seal(data:string): Promise<string | undefined>
  open(data:string): Promise<string>
}
interface RecordEntry { plugin:Plugin, encrypted?:string, memory?:Credentials, controller:AbortController }

function validName(name: string) {
  if (typeof name !== 'string' || !name.trim() || name.length > 50 || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name))
    throw new Error('请输入 1 到 50 个可见字符作为插件名')
  return name.trim()
}

function config(input: PluginInput, old?: Plugin) {
  const preset = presets.find(item => item.id === input.id)
  if (input.id && !old && !preset) throw new Error('插件不存在')
  const plugin: Plugin = { id:preset?.id ?? old?.id ?? randomUUID(), name:preset?.name ?? validName(input.name),
    transport:preset ? preset.url ? 'http' : 'local' : input.transport, auth:preset?.auth ?? input.auth,
    enabled:true, tools:[] }
  if (!preset && plugin.auth !== 'dingtalk') {
    const icon = input.icon ?? old?.icon
    if (icon) {
      if (typeof icon !== 'string' || icon.length > 70000 || !/^data:image\/png;base64,[\w+/]+={0,2}$/.test(icon))
        throw new Error('插件图标格式无效')
      const png = Buffer.from(icon.slice(22), 'base64')
      if (png.length < 45 || png.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452'
        || png.readUInt32BE(16) !== 96 || png.readUInt32BE(20) !== 96)
        throw new Error('插件图标尺寸无效')
      plugin.icon = icon
    }
  }
  const secret: Credentials = {}
  if (plugin.auth === 'dingtalk') {
    if (old && old.auth !== 'dingtalk') throw new Error('不能更改插件类型')
    plugin.transport = 'http'
    plugin.url = dingTalkOrigin
    plugin.name = validName(input.name || '钉钉')
    if (/[?&]key=|:\/\//i.test(plugin.name)) throw new Error('服务名称中不能包含连接地址')
    secret.dingTalkUrl = dingTalkAddress(input.token)
  } else if (plugin.transport === 'stdio') {
    const command = input.command?.trim()
    if (!command || !path.isAbsolute(command) || /^(sudo|pkexec|su|runas|doas)(\.exe)?$/i.test(path.basename(command)) || /[\x00-\x1f]/.test(command)
      || (process.platform === 'win32' && !/^[A-Za-z]:\\.+\.exe$/i.test(command)))
      throw new Error('请填写本地可执行文件的绝对路径')
    if (!Array.isArray(input.args) || input.args.length > 64 || input.args.some(a => typeof a !== 'string' || a.length > 1024 || /[\x00-\x1f]/.test(a)))
      throw new Error('启动参数应为字符串数组')
    plugin.command = command
    plugin.args = input.args
    plugin.auth = 'none'
    if (input.env !== undefined) {
      if (!input.env || typeof input.env !== 'object' || Array.isArray(input.env)
        || Object.entries(input.env).some(([k,v]) => !/^[a-z_][a-z0-9_]*$/i.test(k) || typeof v !== 'string' || v.includes('\0')))
        throw new Error('环境变量应为键值均为字符串的 JSON 对象')
      secret.env = input.env
    }
  } else if (plugin.transport === 'http') {
    if (plugin.id !== 'onedrive') plugin.url = endpoint(preset?.url ?? input.url ?? '')
    if (!['none','bearer','oauth'].includes(plugin.auth)) throw new Error('授权方式无效')
    if (plugin.auth === 'bearer' && input.token?.trim()) {
      if (!/^[\x21-\x7e]{1,16384}$/.test(input.token.trim())) throw new Error('令牌格式无效')
      secret.bearer = input.token.trim()
    }
  } else if (!preset || plugin.transport !== 'local') throw new Error('不支持的 MCP 服务类型')
  return {plugin, secret}
}

// One registry per backend and account. Saving a new endpoint never reuses
// a token issued to another endpoint. Running tasks hold revocable snapshots.
export class PluginStore {
  private records = new Map<string,RecordEntry>()
  private file: string
  private queue = Promise.resolve()
  private refreshing = new Map<AbortController,Promise<Credentials>>()
  private vault: Vault
  private ready: Promise<void>
  constructor(dir:string, vault:Vault) {
    this.vault = vault
    this.file = path.join(dir, 'plugins.json')
    this.ready = this.load()
  }

  private async load() {
    try {
      const rows: RecordEntry[] = JSON.parse(await readFile(this.file, 'utf8'))
      for (const row of rows) this.records.set(row.plugin.id, {plugin:row.plugin, encrypted:row.encrypted, controller:new AbortController()})
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('无法读取本机插件配置')
    }
  }

  async list() {
    await this.ready
    return Array.from(this.records.values(), item => item.plugin)
  }

  private async credentials(entry:RecordEntry): Promise<Credentials> {
    if (entry.memory) return structuredClone(entry.memory)
    if (!entry.encrypted) return {}
    try { return JSON.parse(await this.vault.open(entry.encrypted)) }
    catch { throw new Error('无法读取系统密钥环中的插件凭据，请重新连接') }
  }

  private update(id:string, before:RecordEntry | undefined, plugin?:Plugin, secret?:Credentials, refresh = false) {
    const perform = async () => {
      if (this.records.get(id) !== before) throw new Error('插件配置已更新，请刷新')
      const next = new Map(this.records)
      if (plugin) {
        const sensitive = !!secret && Object.keys(secret).length > 0
        const encrypted = secret === undefined ? before?.encrypted
          : sensitive ? await this.vault.seal(JSON.stringify(secret)).catch(() => undefined) : undefined
        const sessionOnly = secret === undefined ? before?.plugin.sessionOnly : sensitive && !encrypted
        next.set(id, { plugin:{...plugin,sessionOnly}, encrypted, memory:sessionOnly ? secret ?? before?.memory : undefined,
          controller:refresh && before ? before.controller : new AbortController() })
      } else next.delete(id)
      const rows = Array.from(next.values()).filter(r => !r.plugin.sessionOnly).map(({plugin,encrypted}) => ({plugin,encrypted}))
      await mkdir(path.dirname(this.file), {recursive:true,mode:0o700})
      const temp = this.file + '.' + randomUUID()
      await writeFile(temp, JSON.stringify(rows), {mode:0o600,flag:'wx'})
      await rename(temp, this.file)
      this.records = next
      if (!refresh) before?.controller.abort()
    }
    const result = this.queue.then(perform)
    this.queue = result.catch(() => {})
    return result
  }

  async configure(action:Exclude<PluginAction,{type:'list'|'cancel'}>, signal:AbortSignal, launch:(url:string)=>Promise<void>, broker?:Broker) {
    await this.ready
    const id = action.type === 'save' ? action.input.id : action.id
    const previous = id ? this.records.get(id) : undefined
    if (action.type !== 'save' && !previous) throw new Error('插件不存在')
    if (action.type === 'remove') return this.update(action.id,previous)
    if (action.type === 'disable') return this.update(action.id,previous,{...previous!.plugin,enabled:false})
    const {plugin,secret} = action.type === 'save' ? config(action.input,previous?.plugin)
      : { plugin:{...previous!.plugin}, secret:await this.credentials(previous!) }
    if (plugin.auth === 'bearer' && !secret.bearer) {
      if (previous?.plugin.url === plugin.url && previous) secret.bearer = (await this.credentials(previous)).bearer
      if (!secret.bearer) throw new Error('请填写访问令牌')
    }
    if (!previous && this.records.size >= 32) throw new Error('本机最多配置 32 个插件')
    if ([...presets,...Array.from(this.records.values(),r=>r.plugin)].some(r =>
      r.id !== plugin.id && r.name.toLowerCase() === plugin.name.toLowerCase()))
      throw new Error('已存在同名插件')
    if (plugin.transport !== 'stdio') {
      if (registered(plugin)) await authorize(plugin, secret, signal, broker, action.type === 'save' ? launch : undefined)
      const session = await connectPlugin(plugin, secret, signal, async()=>{}, action.type === 'save' ? launch : undefined)
      try { plugin.tools = session.tools.map(t => t.name) }
      finally { await session.close() }
    }
    signal.throwIfAborted()
    if (action.type === 'enable') plugin.enabled = true
    await this.update(plugin.id,previous,plugin,secret,action.type === 'test')
  }

  // Multiple conversations can start at once. Exchange a rotating refresh token
  // only once, without letting cancellation of one task cancel the others.
  private async access(item:RecordEntry, broker?:Broker) {
    const {controller,plugin} = item
    const active = this.refreshing.get(controller)
    if (active) return active
    const refresh = async () => {
      const secret = await this.credentials(item)
      if (registered(plugin) && await authorize(plugin,secret,controller.signal,broker))
        await this.update(plugin.id,item,plugin,secret,true)
      return secret
    }
    const promise = refresh()
    this.refreshing.set(controller,promise)
    try { return await promise }
    finally { this.refreshing.delete(controller) }
  }

  snapshot(ids:string[]) {
    const snapshot = new Map<string,RecordEntry>()
    for (const id of ids) {
      const record = this.records.get(id)
      if (record?.plugin.enabled) snapshot.set(id, record)
    }
    function get(id:string) {
      const item = snapshot.get(id)
      if (!item || item.controller.signal.aborted) throw new Error('插件未启用或配置已更改')
      return item
    }
    return {
      plugin:(id:string) => get(id).plugin,
      connect: async (id:string, task:AbortSignal, cwd?:string, broker?:Broker) => {
        const item = get(id)
        const current = this.records.get(id)!
        const secret = registered(current.plugin) ? await this.access(current,broker) : await this.credentials(current)
        return connectPlugin(item.plugin,secret,AbortSignal.any([task,item.controller.signal]), async () => {
          const latest = this.records.get(id)
          if (latest?.controller !== item.controller) throw new Error('插件配置已更改')
          await this.update(id,latest,latest.plugin,secret,true)
        }, undefined, cwd)
      },
    }
  }

  dispose() {
    for (const record of this.records.values()) record.controller.abort()
    this.records.clear()
  }
}
