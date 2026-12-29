// After pnpm build:desktop, run with node tests/desktop-login.cjs.
// Separate Electron processes share only an isolated profile and the OS keyring.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: pause } = require('node:timers/promises')
const { spawnSync } = require('node:child_process')

if (!process.versions.electron) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cognia-login-'))
  try {
    for (const mode of ['login', 'restore', 'logged-out']) {
      const result = spawnSync(require('electron'), [__filename, mode, home], { stdio: 'inherit', timeout: 35000 })
      assert.equal(result.status, 0, mode)
    }
  } finally { fs.rmSync(home, { recursive: true, force: true }) }
} else {
  const { app, session } = require('electron')
  const [mode, home] = process.argv.slice(-2)
  for (const key of ['home', 'userData', 'temp']) app.setPath(key, home)
  delete process.env.VITE_DEV_SERVER_URL
  const user = { id: '77', username: 'login-test', roles: [{ code: 'ADMIN' }], permissions: [] }
  const pair = { user, refreshToken: 'one-use', accessToken: 'initial-access', expiresIn: 1800 }
  const device = '77.' + 'a'.repeat(64)
  let restores = 0
  let revoked = false
  let enrolled = false
  const fail = error => { console.error(error); app.exit(1) }
  app.whenReady().then(() => {
    for (const protocol of ['http', 'https']) session.defaultSession.protocol.handle(protocol, async request => {
      try {
        if (request.method === 'OPTIONS') return new Response('')
        const name = new URL(request.url).pathname.replace('/api/v1', '')
        let data = []
        if (name === '/settings/public') data = { siteName: 'Cognia' }
        if (name === '/auth/login/options') data = { hasPassword: true }
        if (name === '/auth/login') {
          assert.equal(mode, 'login')
          assert.equal((await request.json()).rememberMe, undefined)
          data = pair
        }
        if (name === '/auth/desktop') {
          assert.equal(request.headers.get('Authorization'), 'Bearer ' + pair.accessToken)
          assert.equal((await request.json()).refreshToken, pair.refreshToken)
          enrolled = true
          data = device
        }
        if (name === '/auth/desktop/restore') {
          assert.equal(mode, 'restore')
          assert.equal((await request.json()).refreshToken, device)
          if (++restores === 1) return new Response('', { status: 503 })
          data = { ...pair, refreshToken: '', accessToken: 'restored-access-' + restores, expiresIn: restores === 2 ? 2 : 1800 }
        }
        if (name === '/auth/desktop/logout') {
          assert.equal((await request.json()).refreshToken, device)
          revoked = true
          return new Response(null, { status: 204 })
        }
        if (name === '/auth/me' || name === '/profiles/me') data = user
        return Response.json({ code: 0, data })
      } catch (error) { fail(error) }
    })
  })
  async function check(wc) {
    const js = code => wc.executeJavaScript(code)
    const until = async code => {
      for (let i = 0; i < 130; i++) {
        if (await js('Boolean(' + code + ')')) return
        await pause(80)
      }
      throw new Error('Timed out: ' + code + ' ' + (await js('document.body.innerText.slice(0,180)')))
    }
    const click = async label => {
      const selector = '[...document.querySelectorAll("button")].find(b => b.innerText.trim() === ' + JSON.stringify(label) + ')'
      await until(selector)
      await js(selector + '.click()')
    }
    const fill = async id => {
      await until('document.getElementById("' + id + '")')
      await js(`{ const el = document.getElementById('${id}'); el.value = 'login-test'; el.dispatchEvent(new Event('input', { bubbles: true })) }`)
    }
    const files = () => fs.readdirSync(path.join(home, 'sessions')).filter(f => f.endsWith('.bin'))
    if (mode === 'login') {
      await fill('account')
      await click('下一步')
      await fill('password')
      assert.equal(await js('!!document.querySelector("#remember-me")'), false)
      await click('登录')
      await until('location.hash.startsWith("#/chat")')
      assert.ok(enrolled, 'enrollment not requested, check the OS keyring')
      assert.equal(files().length, 1)
      const encrypted = fs.readFileSync(path.join(home, 'sessions', files()[0]))
      assert.ok(!encrypted.includes(device))
    } else if (mode === 'restore') {
      await click('重试自动登录')
      await until('location.hash.startsWith("#/chat")')
      for (let i = 0; i < 50 && restores < 3; i++) await pause(80)
      assert.equal(restores, 3, 'short-lived access should renew automatically')
      await js("location.hash='/settings'")
      await click('退出登录')
      await until('document.querySelector("#account")')
      assert.ok(revoked)
      assert.equal(files().length, 0)
    } else {
      await until('document.querySelector("#account")')
      assert.equal(restores, 0)
    }
    assert.equal(await js("localStorage.getItem('cognia.access_token') || localStorage.getItem('cognia.refresh_token')"), null)
    console.log('desktop session passed:', mode)
  }
  app.once('browser-window-created', (_, win) => {
    win.webContents.once('did-finish-load', () => check(win.webContents).then(() => app.quit()).catch(fail))
  })
  setTimeout(() => app.exit(2), 30000).unref()
  require('../dist-electron/main.cjs')
}
