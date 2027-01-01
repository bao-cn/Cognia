import { app, safeStorage } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { secureStorageAvailable } from './desktop-session'
import type { MobileGrant } from './mobile-link'

// One paired phone per desktop profile and API. Never write a plaintext fallback.
export function mobileGrant(api: URL) {
  const dir = path.join(app.getPath('userData'), 'sessions')
  const file = path.join(dir, createHash('sha256').update(api.href).digest('hex') + '.phone')
  return {
    async load(account: string) {
      let bytes: Buffer
      try { bytes = readFileSync(file) }
      catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return
        throw e
      }
      if (!await secureStorageAvailable()) throw new Error('系统密钥环不可用')
      const grant: MobileGrant = JSON.parse((await safeStorage.decryptStringAsync(bytes)).result)
      if (grant.account === account && grant.server === api.href) return grant
    },
    async save(grant: MobileGrant, valid: () => boolean) {
      if (!await secureStorageAvailable()) throw new Error('系统密钥环不可用')
      const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(grant))
      if (process.platform === 'linux' && encrypted.toString('ascii', 0, 3) === 'v10')
        throw new Error('系统密钥环不可用')
      if (!valid()) throw new Error('配对请求已失效')
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const temp = file + '.' + randomUUID()
      try {
        writeFileSync(temp, encrypted, { flag: 'wx', mode: 0o600 })
        renameSync(temp, file)
      } finally { rmSync(temp, { force: true }) }
    },
    remove() { rmSync(file, { force: true }) },
  }
}
