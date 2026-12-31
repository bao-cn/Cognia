import { randomBytes, randomInt, randomUUID, timingSafeEqual, createCipheriv, createDecipheriv } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { isIPv4 } from 'node:net'
import { hostname, networkInterfaces } from 'node:os'

export type LinkInfo = {
  phase: 'qr' | 'pending' | 'active'
  id: string
  account: string
  workspace: string
  expires: number
  qr?: string
  device?: string
  code?: string
}
export type MobileRequest =
  | { action: 'state' }
  | { action: 'start', text: string, id: string }
  | { action: 'stop', id: string }
  | { action: 'guide', id: string, text: string }
  | { action: 'decide', id: string, approval: string, allow: boolean }
export type MobileResponse = { error?: string, workspace?: string, tasks?: unknown[], id?: string }
export type Dispatch = (link: LinkInfo, message: MobileRequest) => Promise<MobileResponse>

const local = (host: string) => ['localhost', '0.0.0.0', '[::1]'].includes(host) ||
  (isIPv4(host) && host.startsWith('127.'))
const privateIP = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/
export function mobileAddresses(api: URL) {
  if (!local(api.hostname)) {
    const lan = (isIPv4(api.hostname) && privateIP.test(api.hostname)) || api.hostname.endsWith('.local')
    if (!lan && api.protocol !== 'https:') throw new Error('公网手机连接需要 HTTPS，请检查桌面端 API 地址')
    return [{ name: lan ? '局域网' : '公网', address: api.hostname }]
  }
  return Object.entries(networkInterfaces()).flatMap(([name, values]) => (values ?? [])
    .filter(v => !v.internal && v.family === 'IPv4' && privateIP.test(v.address))
    .map(v => ({ name, address: v.address })))
    .sort((a, b) => Number(/^(docker|br-|veth)/.test(a.name)) - Number(/^(docker|br-|veth)/.test(b.name)))
}

const secret = () => randomBytes(32).toString('base64url')
function matches(auth: string | undefined, token: string) {
  if (typeof auth !== 'string' || !token) return false
  const expected = Buffer.from(token)
  const received = Buffer.from(auth)
  return expected.length === received.length && timingSafeEqual(expected, received)
}

function command(body: Record<string, unknown>): MobileRequest | undefined {
  const { id, action, text, approval, allow } = body
  if (typeof id !== 'string' || !/^[a-f0-9-]{32,36}$/.test(id)) return
  if (action === 'stop') return { action, id }
  if ((action === 'start' || action === 'guide') && typeof text === 'string' && text.trim() && text.length <= 4000)
    return { action, id, text: text.trim() }
  if (action === 'decide' && typeof approval === 'string' && approval.length <= 128 && typeof allow === 'boolean')
    return { action, id, approval, allow }
}

export class MobileLink {
  private readonly key = randomBytes(32)
  private readonly seen = new Set<string>()
  private readonly stop = new AbortController()
  private room?: { room: string, desktop: string }
  private timer?: NodeJS.Timeout
  private ticket = ''
  private token = ''
  private dispatch: Dispatch
  private changed: (state?: LinkInfo) => void
  private state?: LinkInfo
  private readonly api: URL
  private readonly post: typeof fetch
  constructor(dispatch: Dispatch, changed: (state?: LinkInfo) => void, api: URL, post: typeof fetch = fetch) {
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

  close() {
    clearTimeout(this.timer)
    this.stop.abort()
    if (this.room) void this.relay('close').catch(() => {})
    this.room = undefined
    this.ticket = this.token = ''
    this.state = undefined
    this.changed()
  }

  approve(id: string) {
    const state = this.state
    if (!state || state.id !== id || state.phase !== 'pending' || state.expires <= Date.now())
      throw new Error('配对请求已失效')
    this.publish({ ...state, phase: 'active', code: undefined }, 8 * 3600000)
  }

  private relay(action: string, body?: string, extra: Record<string,string> = {}) {
    const headers: Record<string,string> = { ...extra }
    if (this.room) {
      headers['X-Cognia-Room'] = this.room.room
      headers['X-Cognia-Desktop'] = this.room.desktop
    }
    const timeout = AbortSignal.timeout(action === 'poll' ? 25000 : 10000)
    return this.post(this.api.href.replace(/\/$/, '') + '/mobile/' + action, {
      method: 'POST', body, headers, cache: 'no-store', credentials: 'omit', redirect: 'error',
      signal: action === 'close' ? timeout : AbortSignal.any([timeout, this.stop.signal]),
    })
  }

  async open(address: string, account: string, workspace: string, access: string) {
    const endpoint = new URL(this.api)
    if (local(endpoint.hostname)) endpoint.hostname = address
    const response = await this.relay('open', undefined, { Authorization: 'Bearer ' + access })
    if (!response.ok) throw new Error('无法启用手机控制，请检查后端版本和登录状态')
    const { room, desktop } = await response.json()
    if (![room, desktop].every(v => typeof v === 'string' && /^[\w-]{43}$/.test(v)))
      throw new Error('手机控制接口返回异常，请检查后端版本')
    this.room = { room, desktop }
    if (this.stop.signal.aborted) return this.close()
    this.ticket = secret()
    const qr = JSON.stringify({ cognia: 2, api: endpoint.href, room, key: this.key.toString('base64url'), ticket: this.ticket })
    this.publish({ id: randomUUID(), phase: 'qr', workspace, account, qr, expires: 0 }, 120000)
    void this.listen()
  }

  // Poll only the configured backend. A response is authenticated against its
  // request nonce, so a relay cannot substitute or replay earlier task results.
  private async listen() {
    while (this.state) {
      try {
        const poll = await this.relay('poll')
        if (poll.status === 410) return this.close()
        if (poll.status === 204) continue
        if (!poll.ok) throw new Error()
        const packet = await poll.text()
        const id = packet.slice(0, 36)
        if (!/^[a-f0-9-]{36}$/.test(id) || packet[36] !== '.') throw new Error()
        const bytes = Buffer.from(packet.slice(37), 'base64')
        const nonce = bytes.subarray(0, 12)
        const tag = nonce.toString('base64')
        if (this.seen.size >= 32000) return this.close()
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
        await this.relay('reply', body.toString('base64'), { 'X-Cognia-Request': id })
        if (!this.token && !this.ticket) return this.close()
      } catch {
        if (this.stop.signal.aborted || (!this.token && !this.ticket)) return this.close()
        await sleep(1500)
      }
    }
  }

  private async handle({ token, path, body }: { token: string, path: string, body: Record<string,unknown> }) {
    const state = this.state
    if (!state || state.expires <= Date.now()) return { status: 401 }
    if (path === '/pair') {
      if (state.phase !== 'qr' || !matches(token, this.ticket)) return { status: 401 }
      this.ticket = ''
      this.token = secret()
      const code = randomInt(100000, 1000000).toString()
      this.publish({ ...state, phase: 'pending', qr: undefined, code,
        device: body.device === 'iOS' ? 'iOS' : 'Android' }, 60000)
      return { token: this.token, code, computer: hostname() }
    }
    if (!matches(token, this.token)) return { status: 401 }
    if (path === '/disconnect') {
      this.token = ''
      return {}
    }
    if (path === '/state' && state.phase === 'pending') return { pending: true }
    if (state.phase !== 'active') return { status: 403 }
    const message: MobileRequest | undefined = path === '/state' ? { action: 'state' }
      : path === '/command' ? command(body) : undefined
    if (!message) return { status: 400 }
    const answer = await this.dispatch(state, message)
    if (this.state !== state) return { status: 401 }
    return { ...answer, expires: state.expires }
  }
}
