import { randomBytes, randomInt, randomUUID, timingSafeEqual, createCipheriv, createDecipheriv } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { isIPv4 } from 'node:net'
import { hostname, networkInterfaces } from 'node:os'

export type LinkInfo = {
  phase: 'qr' | 'pending' | 'active'
  id: string
  account: string
  api: string
  expires: number
  qr?: string
  device?: string
  code?: string
  remember?: boolean
  reconnecting?: boolean
}
export type MobileRequest =
  | { action: 'state', focus?: string }
  | { action: 'options' }
  | { action: 'history', workspaceId: string, conversationId: string }
  | { action: 'pin' | 'archive' | 'rename', workspaceId: string, conversationId: string, value: boolean, title?: string }
  | { action: 'library', offset: number, archived: boolean }
  | { action: 'upload', id: string, data: string, name: string, offset: number, last: boolean }
  | { action: 'file', id: string, offset: number }
  | { action: 'feedback', id: string, value: 'LIKE' | 'DISLIKE' }
  | { action: 'mode', id: string, mode: 'ask' | 'auto' | 'full' }
  | { action: 'list', workspaceId: string, offset: number }
  | { action: 'start', text: string, id: string, workspaceId?: string, conversationId?: string,
      model?: string, effort?: string, mode?: 'ask' | 'auto' | 'full', files?: string[], channels?: string[], skills?: string[], webSearch?: boolean, research?: boolean }
  | { action: 'stop', id: string }
  | { action: 'guide', id: string, text: string }
  | { action: 'decide', id: string, approval: string, allow: boolean }
export type MobileResponse = {
  [key: string]: unknown
  error?: string, workspace?: string, workspaceId?: string, workspaces?: { id: string, name: string }[]
  tasks?: unknown[], id?: string, conversations?: unknown[], messages?: unknown[], more?: boolean, canRead?: boolean
}
export type Dispatch = (link: LinkInfo, message: MobileRequest) => Promise<MobileResponse>

const local = (host: string) => ['localhost', '0.0.0.0', '[::1]'].includes(host) ||
  (isIPv4(host) && host.startsWith('127.'))
const privateIP = /^(10\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/
const virtual = /^(docker|br-|veth|virbr|vmnet|vboxnet|VirtualBox|VMware|vEthernet|WSL|utun|tun\d|tap\d)/i
const wireless = /^(wl|wi-?fi|无线)/i

export function localApi(api: URL) {
  return local(api.hostname) || (isIPv4(api.hostname) && privateIP.test(api.hostname)) || api.hostname.endsWith('.local')
}

export function mobileAddresses(api: URL, interfaces = networkInterfaces()) {
  if (!local(api.hostname)) {
    const lan = localApi(api)
    if (!lan && api.protocol !== 'https:') throw new Error('公网手机连接需要 HTTPS，请检查桌面端 API 地址')
    return [{ name: lan ? '局域网' : '公网', address: api.hostname }]
  }
  return Object.entries(interfaces).filter(([name]) => !virtual.test(name)).flatMap(([name, values]) => (values ?? [])
    .filter(v => !v.internal && v.family === 'IPv4' && privateIP.test(v.address))
    .map(v => ({ name, address: v.address })))
    .sort((a, b) => Number(wireless.test(b.name)) - Number(wireless.test(a.name)))
}

const secret = () => randomBytes(32).toString('base64url')
function matches(auth: string | undefined, token: string) {
  if (typeof auth !== 'string' || !token) return false
  const expected = Buffer.from(token)
  const received = Buffer.from(auth)
  return expected.length === received.length && timingSafeEqual(expected, received)
}

function command(body: Record<string, unknown>): MobileRequest | undefined {
  const { id, action, text, approval, allow, workspaceId, conversationId, offset } = body
  if (workspaceId !== undefined && (typeof workspaceId !== 'string' || !workspaceId || workspaceId.length > 128)) return
  if (conversationId !== undefined && (typeof conversationId !== 'string' || !/^[\w-]{1,64}$/.test(conversationId))) return
  const { mode, files, model, effort, value, channels, skills } = body
  if (action === 'options') return { action }
  if (mode !== undefined && mode !== 'ask' && mode !== 'auto' && mode !== 'full') return
  if (action === 'history' && workspaceId && conversationId) return { action, workspaceId, conversationId }
  if (action === 'rename' && workspaceId && conversationId && typeof text === 'string' && text.trim() && text.length <= 60)
    return { action, workspaceId, conversationId, value: true, title: text.trim() }
  if ((action === 'archive' || action === 'pin') && workspaceId && conversationId && typeof value === 'boolean')
    return { action, workspaceId, conversationId, value }
  if (action === 'library' && typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 && offset <= 100000)
    return { action, offset, archived: body.archived === true }
  if (action === 'feedback' && typeof id === 'string' && /^\d{1,20}$/.test(id) && (value === 'LIKE' || value === 'DISLIKE'))
    return { action, id, value }
  if (action === 'list' && workspaceId && typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 && offset <= 100000)
    return { action, workspaceId, offset }
  if (typeof id !== 'string' || !/^[a-f0-9-]{32,36}$/.test(id)) return
  if (action === 'mode' && mode) return { action, id, mode }
  if (typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 && offset <= 67108864) {
    if (action === 'file') return { action, id, offset }
    if (action === 'upload' && typeof body.name === 'string' && body.name.length <= 220 &&
        !/[\\/\x00-\x1f]/.test(body.name) && typeof body.data === 'string' && /^[a-zA-Z0-9+/]{1,350000}={0,2}$/.test(body.data))
      return { action, id, name: body.name, data: body.data, offset, last: body.last === true }
  }
  if (action === 'stop') return { action, id }
  if ((action === 'start' || action === 'guide') && typeof text === 'string' && text.trim() && text.length <= 4000) {
    if (action === 'guide') return { action, id, text: text.trim() }
    if (conversationId && !workspaceId) return
    if (files !== undefined && (!Array.isArray(files) || files.length > 6 ||
      files.some(v => typeof v !== 'string' || !/^[a-f0-9-]{32,36}$/.test(v)))) return
    if (model !== undefined && (typeof model !== 'string' || !/^\d{1,20}$/.test(model))) return
    if (effort !== undefined && (typeof effort !== 'string' || effort.length > 32)) return
    const validIds = (ids: unknown, limit: number): ids is string[] | undefined => ids === undefined ||
      (Array.isArray(ids) && ids.length <= limit && ids.every(v => typeof v === 'string' && v.length <= 128))
    if (!validIds(channels, 50) || !validIds(skills, 8)) return
    return { action, id, text: text.trim(), workspaceId, conversationId, channels, skills, files, model, effort, mode,
      webSearch: body.webSearch === true, research: body.research !== false }
  }
  if (action === 'decide' && typeof approval === 'string' && approval.length <= 128 && typeof allow === 'boolean')
    return { action, id, approval, allow }
}

export type MobileGrant = {
  account: string, server: string, api: string, device: string,
  room: string, resume: string, key: string, token: string
}
type GrantStore = {
  save(grant: MobileGrant, valid: () => boolean): Promise<void>
  remove(): void
}

export class MobileLink {
  private key = randomBytes(32)
  private resumeSecret?: string
  private epoch = secret()
  private store?: GrantStore
  private readonly seen = new Set<string>()
  private readonly stop = new AbortController()
  private room?: { room: string, desktop: string }
  private timer?: NodeJS.Timeout
  private stream?: string
  private ticket = ''
  private sequence = 0
  private sending = false
  private latest?: string

  async push(id: string, data: string) {
    if (!this.stream || this.state?.id !== id || this.state.phase !== 'active' || data.length > 90000) return
    this.latest = data
    if (this.sending) return
    this.sending = true
    try {
      while (this.latest && !this.stop.signal.aborted) {
        const update = this.latest
        this.latest = undefined
        const iv = randomBytes(12)
        const seal = createCipheriv('aes-256-gcm', this.key, iv)
        seal.setAAD(Buffer.from('cognia/v2/event'))
        const plain = JSON.stringify({ seq: ++this.sequence, epoch: this.epoch, update: JSON.parse(update) })
        const packet = Buffer.concat([iv, seal.update(plain), seal.final(), seal.getAuthTag()])
        await this.relay('event', packet.toString('base64'))
      }
    } catch { /* The next state sync repairs an interrupted stream. */ }
    finally { this.sending = false }
  }
  private token = ''
  private dispatch: Dispatch
  private changed: (state?: LinkInfo) => void
  private state?: LinkInfo
  private readonly api: URL
  private readonly post: typeof fetch
  constructor(dispatch: Dispatch, changed: (state?: LinkInfo) => void, api: URL, post: typeof fetch = fetch, store?: GrantStore) {
    this.store = store
    this.api = api
    this.post = post
    this.dispatch = dispatch
    this.changed = changed
  }

  private publish(state: LinkInfo, lifetime: number) {
    clearTimeout(this.timer)
    this.state = { ...state, expires: Date.now() + lifetime }
    this.timer = setTimeout(() => this.close(), lifetime)
    this.changed(this.state)
  }

  close(revoke = true) {
    const forget = revoke && this.state?.phase === 'active' && this.state.remember
    if (forget) this.store!.remove()
    clearTimeout(this.timer)
    this.stop.abort()
    if (this.room) void this.relay('close', undefined, forget ? { 'X-Cognia-Revoke': '1' } : {}).catch(() => {})
    this.room = undefined
    this.ticket = this.token = ''
    this.state = undefined
    this.changed()
  }

  approve(id: string) {
    const state = this.state
    if (!state || state.id !== id || state.phase !== 'pending' || state.expires <= Date.now())
      throw new Error('配对请求已失效')
    if (!state.remember) {
      this.publish({ ...state, phase: 'active', code: undefined }, 8 * 3600000)
      return
    }
    return this.remember(state)
  }

  private async remember(state: LinkInfo) {
    await this.store!.save({
      account: state.account, server: this.api.href, api: state.api, device: state.device!,
      room: this.room!.room, resume: this.resumeSecret!, key: this.key.toString('base64url'), token: this.token,
    }, () => this.state === state && state.expires > Date.now())
    clearTimeout(this.timer)
    this.state = { ...state, phase: 'active', code: undefined, expires: Number.MAX_SAFE_INTEGER }
    this.changed(this.state)
  }

  restore(grant: MobileGrant) {
    this.key = Buffer.from(grant.key, 'base64url')
    this.token = grant.token
    this.resumeSecret = grant.resume
    this.room = { room: grant.room, desktop: '' }
    this.state = { id: randomUUID(), account: grant.account, api: grant.api, device: grant.device,
      phase: 'active', expires: Number.MAX_SAFE_INTEGER, remember: true, reconnecting: true }
    this.changed(this.state)
  }

  private offline() {
    if (this.state?.phase !== 'active' || !this.state.remember) return this.close()
    this.stream = undefined
    this.state = { ...this.state, reconnecting: true }
    this.changed(this.state)
  }

  async reconnect(account: string, access: string) {
    const state = this.state
    if (!state?.reconnecting || state.account !== account) return
    const response = await this.relay('open', undefined, {
      Authorization: 'Bearer ' + access, 'X-Cognia-Resume': this.resumeSecret!,
    })
    if (response.status === 409) return this.close()
    if (!response.ok) throw new Error('手机连接恢复失败')
    const { room, desktop, stream, resumable } = await response.json()
    if (this.state !== state) return
    if (!resumable || room !== this.room?.room || ![desktop, stream].every(v => typeof v === 'string' && /^[\w-]{43}$/.test(v)))
      throw new Error('请检查手机控制服务版本')
    this.room = { room, desktop }
    this.stream = stream
    this.state = { ...state, reconnecting: false }
    this.changed(this.state)
    void this.listen()
  }

  private relay(action: string, body?: string, extra: Record<string,string> = {}) {
    const headers: Record<string,string> = { ...extra }
    if (this.room && action !== 'open') {
      headers['X-Cognia-Room'] = this.room.room
      headers['X-Cognia-Desktop'] = this.room.desktop
    }
    const timeout = AbortSignal.timeout(action === 'poll' ? 25000 : 10000)
    return this.post(this.api.href.replace(/\/$/, '') + '/mobile/' + action, {
      method: 'POST', body, headers, cache: 'no-store', credentials: 'omit', redirect: 'error',
      signal: action === 'close' ? timeout : AbortSignal.any([timeout, this.stop.signal]),
    })
  }

  // Exercise both legs before advertising a QR. Never send the desktop
  // capability or login token to the address substituted for loopback.
  private async checkRelay(endpoint: URL, room: string) {
    const probe = secret()
    const answer = secret()
    const signal = AbortSignal.any([AbortSignal.timeout(6500), this.stop.signal])
    const call = this.post(endpoint.href.replace(/\/$/, '') + '/mobile/call', {
      method: 'POST', body: probe, headers: { 'X-Cognia-Room': room, 'Content-Type': 'text/plain' },
      credentials: 'omit', redirect: 'error', signal,
    }).then(async response => {
      if (response.status !== 200 || await response.text() !== answer) throw new Error()
    })
    const respond = async () => {
      const poll = await this.relay('poll')
      const packet = await poll.text()
      if (poll.status !== 200 || !/^[a-f0-9-]{36}$/.test(packet.slice(0, 36)) || packet.slice(36) !== '.' + probe)
        throw new Error()
      const reply = await this.relay('reply', answer, { 'X-Cognia-Request': packet.slice(0, 36) })
      if (!reply.ok) throw new Error()
    }
    try { await Promise.all([call, respond()]) }
    catch {
      throw new Error('手机控制自检失败（' + endpoint.host + '）。' + (localApi(endpoint)
        ? '请确认后端监听 0.0.0.0，并检查网卡、端口和防火墙。'
        : '请检查后端与反向代理，确保手机控制请求转发到同一实例。'))
    }
  }

  async open(address: string | string[], account: string, access: string) {
    const candidates = [...new Set(Array.isArray(address) ? address : [address])].slice(0, 12)
    const resume = secret()
    const response = await this.relay('open', undefined, { Authorization: 'Bearer ' + access,
      ...(this.store && { 'X-Cognia-Resume': resume }) })
    if (!response.ok) throw new Error('无法启用手机控制，请检查后端版本和登录状态')
    const { room, desktop, stream, resumable } = await response.json()
    if (resumable && this.store) this.resumeSecret = resume
    if (typeof stream === 'string' && /^[\w-]{43}$/.test(stream)) this.stream = stream
    if (![room, desktop].every(v => typeof v === 'string' && /^[\w-]{43}$/.test(v)))
      throw new Error('手机控制接口返回异常，请检查后端版本')
    this.room = { room, desktop }
    if (this.stop.signal.aborted) return this.close()
    const endpoint = new URL(this.api)
    if (local(endpoint.hostname)) endpoint.hostname = candidates[0]!
    // Test the configured relay once. The phone verifies each candidate using
    // a sealed, non-consuming probe, then submits the single-use ticket once.
    for (let i = 0; i < candidates.length; i++) {
      if (local(this.api.hostname)) endpoint.hostname = candidates[i]!
      try { await this.checkRelay(endpoint, room); break }
      catch (e) { if (i === candidates.length - 1 || this.stop.signal.aborted) throw e }
    }
    if (this.stop.signal.aborted) return
    this.ticket = secret()
    const qr = JSON.stringify({ cognia: 2, api: endpoint.href, hosts: candidates.length > 1 ? candidates : undefined, room, key: this.key.toString('base64url'), ticket: this.ticket })
    this.publish({ id: randomUUID(), phase: 'qr', api: endpoint.href, account, qr, expires: 0 }, 120000)
    void this.listen()
  }

  // Poll only the configured backend. A response is authenticated against its
  // request nonce, so a relay cannot substitute or replay earlier task results.
  private async listen() {
    while (this.state) {
      try {
        const poll = await this.relay('poll')
        if (poll.status === 410) return this.offline()
        if (poll.status === 204) continue
        if (!poll.ok) throw new Error()
        const packet = await poll.text()
        const id = packet.slice(0, 36)
        if (!/^[a-f0-9-]{36}$/.test(id) || packet[36] !== '.') throw new Error()
        const bytes = Buffer.from(packet.slice(37), 'base64')
        const nonce = bytes.subarray(0, 12)
        const tag = nonce.toString('base64')
        if (this.seen.size >= 32000) {
          if (!this.state.remember) return this.close()
          this.epoch = secret()
          this.seen.clear()
        }
        let answer: object = { status: 401 }
        if (!this.seen.has(tag)) {
          try {
            const cipher = createDecipheriv('aes-256-gcm', this.key, nonce)
            cipher.setAAD(Buffer.from('cognia/v2/request'))
            cipher.setAuthTag(bytes.subarray(-16))
            const plain = Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()])
            this.seen.add(tag)
            answer = await this.handle(JSON.parse(plain.toString()))
          } catch { answer = { status: 400 } }
        }
        const iv = randomBytes(12)
        const seal = createCipheriv('aes-256-gcm', this.key, iv)
        seal.setAAD(Buffer.concat([Buffer.from('cognia/v2/reply'), nonce]))
        const body = Buffer.concat([iv, seal.update(JSON.stringify(answer)), seal.final(), seal.getAuthTag()])
        const reply = await this.relay('reply', body.toString('base64'), { 'X-Cognia-Request': id })
        if (!this.token && !this.ticket) return this.close()
        if (reply.status === 410) return this.offline()
        if (!reply.ok) throw new Error()
      } catch {
        if (this.stop.signal.aborted || (!this.token && !this.ticket)) return this.close()
        await sleep(1500)
      }
    }
  }

  private async handle({ token, path, body, epoch }: { token: string, path: string, epoch?: string, body: Record<string,unknown> }) {
    const state = this.state
    if (!state || state.expires <= Date.now()) return { status: 401 }
    if (path === '/probe' && state.phase === 'qr' && matches(token, this.ticket)) return { reachable: true }
    if (path === '/pair') {
      if (state.phase !== 'qr' || !matches(token, this.ticket)) return { status: 401 }
      this.ticket = ''
      this.token = secret()
      const code = randomInt(100000, 1000000).toString()
      this.publish({ ...state, phase: 'pending', qr: undefined, code,
        remember: !!this.resumeSecret && body.remember === true, device: body.device === 'iOS' ? 'iOS' : 'Android' }, 60000)
      return { token: this.token, code, computer: hostname(), epoch: this.epoch }
    }
    if (!matches(token, this.token)) return { status: 401 }
    // Only read-only state requests can bootstrap a new desktop epoch.
    // Captured commands cannot be replayed after a restart or nonce-cache rotation.
    if (state.remember && path !== '/state' && !matches(epoch, this.epoch)) return { status: 409 }
    if (path === '/disconnect') {
      this.token = ''
      return {}
    }
    if (path === '/state' && state.phase === 'pending') return { pending: true }
    if (state.phase !== 'active') return { status: 403 }
    const message: MobileRequest | undefined = path === '/state' ? { action: 'state', focus: typeof body?.focus === 'string' ? body.focus : undefined }
      : path === '/command' ? command(body) : undefined
    if (!message) return { status: 400 }
    const seq = this.sequence
    const answer = await this.dispatch(state, message)
    if (this.state !== state) return { status: 401 }
    return { ...answer, expires: state.expires, ...(path === '/state' ? { stream: this.stream, seq, epoch: this.epoch, remember: state.remember } : {}) }
  }
}
