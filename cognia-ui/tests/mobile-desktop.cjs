// Invoked by MobileDesktopTest after pnpm build:desktop.
// Requires Dart on PATH and flutter pub get in ../cognia-mobile.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const { setTimeout: pause } = require('node:timers/promises')
const { app, session } = require('electron')
const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cognia-mobile-'))
for (const key of ['home', 'userData', 'temp']) app.setPath(key, home)
delete process.env.VITE_DEV_SERVER_URL
const user = { id: '77', username: 'tester', roles: [{ code: 'ADMIN' }], permissions: ['chat:use', 'chat:read'] }
const data = {
  '/auth/me': user, '/profiles/me': { ...user, teams: [], channels: [] },
  '/settings/public': { siteName: 'Cognia', defaultLanguage: 'zhCn' },
  '/chat/models': [{ id: 1, name: 'test', model: 'test', provider: 'test', supportsTools: true }],
  '/chat/tools/desktop': { account: user.id, plan: '', answer: '', allowed: ['write_file'], agent: { permissionCeiling: 'full' } },
}
const rounds = new Set()
let turns = 0, guided = false, state, dart
app.whenReady().then(() => {
  // Only site/model responses are stubbed. The LAN transport, renderer, Agent,
  // approval, and file tool are the built desktop application.
  for (const protocol of ['http','https']) session.defaultSession.protocol.handle(protocol, async request => {
    const name = new URL(request.url).pathname.replace('/api/v1', '')
    if (name === '/mobile/open') return Response.json({
      room: process.env.TEST_ROOM, desktop: process.env.TEST_DESKTOP,
    })
    if (name.startsWith('/mobile/')) {
      const headers = {}
      request.headers.forEach((value, key) => { if (key.startsWith('x-cognia-')) headers[key] = value })
      return fetch('http://127.0.0.1:' + process.env.TEST_RELAY_PORT + '/api/v1' + name,
        { method: 'POST', headers, body: await request.text() })
    }
    if (name === '/chat/turns') {
      assert.equal((await request.json()).workspaceId, 'default')
      return Response.json({ code: 0, data: { conversationId: String(++turns).padStart(32,'0'), userMessageId: '101' } })
    }
    if (name === '/chat/stream') {
      const payload = await request.json()
      if (JSON.stringify(payload).includes('请简短回复')) guided = true
      const delta = !payload.jsonOutput ? '已完成' : rounds.has(payload.conversationId) ? '{"tool":"finish"}'
        : JSON.stringify({ tool: 'write_file', arguments: { path: 'phone.txt', content: 'from phone' } })
      rounds.add(payload.conversationId)
      return new Response([{ type: 'text', delta }, { type: 'done' }].map(m => 'data:' + JSON.stringify(m) + '\n\n').join(''))
    }
    return Response.json({ code: 0, data: data[name] ?? [] })
  })
})
app.once('browser-window-created', (_, win) => {
  win.show = () => {}
  const wc = win.webContents
  const send = wc.send.bind(wc)
  wc.send = (name, ...args) => {
    if (name === 'mobile:status') state = args[0]
    return send(name, ...args)
  }
  const run = expr => wc.executeJavaScript(expr)
  async function until(check) {
    for (let i = 0; i < 90; i++) {
      if (await check()) return
      await pause(100)
    }
    throw Error(await run('document.body.innerText.slice(-400)'))
  }
  const click = label => until(() => run(`(() => {
    const b = [...document.querySelectorAll("button")].find(b => b.innerText.includes("${label}") && !b.disabled)
    if (b) {b.click(); return true}
  })()`))
  wc.once('did-finish-load', async () => {
    await run("localStorage.setItem('cognia.access_token','test-only'); location.hash='/settings'")
    wc.once('did-finish-load', async () => {
      try {
        await click('手机控制')
        await click('生成配对二维码')
        await until(() => state?.qr && run("!!document.querySelector('.qr-host svg')"))
        let payload = state.qr
        if (process.env.COGNIA_QR_READER) {
          await pause(450)
          const rect = await run(`(() => {
            const {x,y,width,height} = document.querySelector('.qr-host').getBoundingClientRect()
            return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
          })()`)
          const png = (await wc.capturePage(rect, { stayHidden: true })).toPNG()
          payload = execFileSync(process.env.COGNIA_QR_READER, { input: png, encoding: 'utf8' }).trim()
          assert(payload === state.qr, 'Rendered QR did not decode to the expected pairing data')
        }
        dart = spawn('dart', ['run', 'tool/desktop_test.dart'], {
          cwd: path.resolve(__dirname, '../../cognia-mobile'), stdio: ['pipe','pipe','inherit'],
        })
        const exit = new Promise((resolve, reject) => {
          dart.once('error', reject)
          dart.once('exit', code => code === 0 ? resolve() : reject(Error('Dart failed ' + code)))
          dart.stdout.once('data', async chunk => {
            try {
              assert(state?.phase === 'pending' && state.code === chunk.toString().trim())
              await click('验证码一致，允许连接')
            } catch (e) { reject(e) }
          })
        })
        // Point both ends at this test's random Tomcat port.
        const qr = JSON.parse(payload)
        const endpoint = new URL(qr.api)
        assert.notEqual(endpoint.hostname, 'localhost')
        assert.equal(endpoint.pathname, '/api/v1')
        endpoint.port = process.env.TEST_RELAY_PORT
        dart.stdin.end(JSON.stringify({ ...qr, api: endpoint.href }) + '\n')
        await exit
        await until(() => !state)
        assert.equal(turns, 2)
        assert(guided)
        const dir = path.join(home,'.cognia','workspace')
        const files = fs.readdirSync(dir, { recursive: true }).filter(file => file.endsWith('phone.txt'))
        assert.equal(files.length, 1)
        assert.equal(fs.readFileSync(path.join(dir, files[0]), 'utf8'), 'from phone')
        console.log('PASS Electron + Spring MVC + Dart: encrypted relay, pairing, resume, dispatch, approval, guidance, file, stop, revoke')
        app.quit()
      } catch (e) { console.error(e); app.exit(1) }
    })
    wc.reload()
  })
})
app.once('will-quit', () => {
  dart?.kill()
  fs.rmSync(home, { recursive: true, force: true })
})
setTimeout(() => app.exit(2), 45000).unref()
require(path.resolve(process.env.COGNIA_TEST_ASAR || path.join(__dirname, '..'), 'dist-electron/main.cjs'))
