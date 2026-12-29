import { app, net, safeStorage } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { LoginResult } from '../src/types/api'

// Chromium can select basic_text on unrecognised Wayland desktops even when
// Secret Service is running. Respect an explicit choice and KDE's KWallet.
if (process.platform === 'linux' && !app.commandLine.hasSwitch('password-store')
    && !/kde|plasma/i.test(process.env.XDG_CURRENT_DESKTOP ?? '') && !process.env.KDE_FULL_SESSION) {
  app.commandLine.appendSwitch('password-store', 'gnome-libsecret')
}

export async function secureStorageAvailable() {
  if (!await safeStorage.isAsyncEncryptionAvailable()) return false
  return process.platform !== 'linux' || !['unknown', 'basic_text'].includes(safeStorage.getSelectedStorageBackend())
}

export function desktopSession(api: URL) {
  const base = api.href.replace(/\/+$/, '')
  const scope = createHash('sha256').update(base).digest('hex')
  const directory = path.join(app.getPath('userData'), 'sessions')
  const file = path.join(directory, scope + '.bin')
  let current: string | undefined

  async function post<T>(action: string, refreshToken: string, access?: string): Promise<T | null> {
    const response = await net.fetch(base + '/auth/desktop' + action, {
      method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store',
      signal: AbortSignal.timeout(action === '/logout' ? 4000 : 15000),
      headers: { 'Content-Type': 'application/json', ...(access && { Authorization: 'Bearer ' + access }) },
      body: JSON.stringify({ refreshToken }),
    })
    if (response.status === 204 && action === '/logout') return null
    if (response.status === 401) {
      // An upstream proxy can also return 401. Only the API can revoke a grant.
      const error = await response.json() as { code?: number }
      if ([40101, 40102, 40104].includes(error.code ?? 0)) return null
    }
    if (!response.ok) throw new Error('设备登录服务暂时不可用')
    const payload = await response.json() as { code: number, data: T }
    if (payload.code !== 0 || !payload.data) throw new Error('设备登录响应无效')
    return payload.data
  }

  async function save(token: string) {
    const encrypted = await safeStorage.encryptStringAsync(token)
    // Linux v10 is the Chromium fallback without a system secret.
    if (process.platform === 'linux' && encrypted.toString('ascii', 0, 3) === 'v10')
      throw new Error('系统密钥环不可用')
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const temp = file + '.' + randomUUID()
    try {
      await writeFile(temp, encrypted, { flag: 'wx', mode: 0o600 })
      await rename(temp, file)
    } finally {
      await rm(temp, { force: true })
    }
  }

  async function load() {
    if (current) return current
    const encrypted = await readFile(file).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
      return null
    })
    if (!encrypted) return
    if (!await secureStorageAvailable()) throw new Error('系统密钥环不可用')
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(encrypted)
    if (shouldReEncrypt) await save(result).catch(() => {})
    current = result
    return current
  }

  async function forget() {
    const token = current
    current = undefined
    // Removing the local copy must not depend on network availability.
    try { await rm(file, { force: true }) }
    finally { if (token) await post('/logout', token).catch(() => {}) }
  }

  async function enroll(access: string, refresh: string) {
    if (!access || !refresh || typeof access !== 'string' || typeof refresh !== 'string')
      throw new Error('缺少登录凭据')
    await forget()
    if (!await secureStorageAvailable()) return 'unavailable'
    const token = await post<string>('', refresh, access)
    if (!token || typeof token !== 'string') throw new Error('设备登录失败')
    current = token
    try { await save(token) }
    catch { return 'memory' }
    return 'saved'
  }

  async function restore() {
    const token = await load()
    if (!token) return null
    const result = await post<LoginResult>('/restore', token)
    if (!result) {
      current = undefined
      await rm(file, { force: true })
      return null
    }
    if (!result.accessToken || !result.user) throw new Error('登录状态无效')
    return { ...result, refreshToken: '' }
  }

  // Serialize renderer reloads, renewals and logout so a late write cannot undo logout.
  let pending = Promise.resolve()
  function queue<T>(work: () => Promise<T>) {
    const result = pending.then(work)
    pending = result.then(() => {}, () => {})
    return result
  }
  return {
    restore: () => queue(restore),
    enroll: (access: string, refresh: string) => queue(() => enroll(access, refresh)),
    forget: () => queue(forget),
  }
}
