// Invoked by MobileDesktopTest after pnpm build:desktop.
// Requires Dart on PATH and flutter pub get in ../cognia-mobile.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const { setTimeout: pause } = require('node:timers/promises')
const { createInterface } = require('node:readline')
const { app, session } = require('electron')
const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cognia-mobile-'))
for (const key of ['home', 'userData', 'temp']) app.setPath(key, home)
delete process.env.VITE_DEV_SERVER_URL
const user = { id: '77', username: 'tester', roles: [{ code: 'ADMIN' }], permissions: ['chat:use', 'chat:read'] }
const data = {
  '/auth/me': user, '/profiles/me': { ...user, teams: [], channels: [] },
  '/settings/public': { siteName: 'Cognia', defaultLanguage: 'zhCn' },
  '/chat/memory': { enabled: true, items: [] },
  '/chat/models': [{ id: 1, name: 'test', model: 'test', provider: 'test', supportsTools: true, thinking: true, reasoningLevels: ['low','high'] }],
  '/chat/tools/desktop': { account: user.id, plan: '', answer: '', allowed: ['write_file'], agent: { permissionCeiling: 'full' } },
}
const project = '9f39cdf4-888e-49aa-845d-0ff73034554f'
const prior = { id: 'a'.repeat(32), title: '已有对话', workspaceId: project }
data['/chat/workspaces/preview'] = [prior, { ...prior, id: 'b'.repeat(32), workspaceId: 'archived' }]
data['/chat/conversations'] = [prior]
data['/chat/conversations/' + prior.id] = { ...prior, messages: [
  { role: 'user', id: '11', content: '以前的问题', attachments: [{ type:'TEXT', name:'说明.md', text:'sample' }] },
  { role: 'assistant', id: '12', content: '以前的回答', reasoning: 'private', attachments: ['private'],
    citations: [{ kind:'DOCUMENT', index:1, title:'项目说明', snippet:'摘要', pageNumber:2, url:'private' }] },
] }
const rounds = new Set()
// Only change the port. Both the advertised LAN host and loopback must work.
let lastPoll
const direct = global.fetch
global.fetch = (url, init) => {
  const endpoint = new URL(url)
  assert(endpoint.pathname.startsWith('/api/v1/mobile/'))
  endpoint.port = process.env.TEST_RELAY_PORT
  if (endpoint.pathname.endsWith('/poll')) lastPoll = { url: endpoint.href, headers: init.headers }
  return direct(endpoint, init)
}
let turns = 0, guided = false, state, dart
app.whenReady().then(() => {
  // Only site/model responses are stubbed. The LAN transport, renderer, Agent,
  // approval, and file tool are the built desktop application.
  for (const protocol of ['http','https']) session.defaultSession.protocol.handle(protocol, async request => {
    const name = new URL(request.url).pathname.replace('/api/v1', '')
    if (name.startsWith('/mobile/')) {
      const headers = {}
      request.headers.forEach((value, key) => { if (key.startsWith('x-cognia-') || key === 'authorization') headers[key] = value })
      return direct('http://127.0.0.1:' + process.env.TEST_RELAY_PORT + '/api/v1' + name,
        { method: 'POST', headers, body: await request.text() })
    }
    if (request.method === 'PUT' && name.startsWith('/chat/conversations/' + prior.id + '/')) {
      const key = { title:'title', pin:'pinned', archive:'archived' }[name.split('/').at(-1)]
      assert(key)
      const body = await request.json()
      prior[key] = body[key]
      data['/chat/conversations/' + prior.id][key] = body[key]
      return Response.json({ code:0 })
    }
    if (name === '/chat/conversations') {
      const archived = new URL(request.url).searchParams.get('archived') === 'true'
      return Response.json({ code:0, data: !!prior.archived === archived ? [prior] : [] })
    }
    if (name === '/chat/attachments') {
      const file = (await request.formData()).get('file')
      assert.equal(file.name, 'note.txt')
      assert.equal(file.size, 196612)
      assert.equal((await file.text()).slice(-4), 'test')
      return Response.json({ code: 0, data: { kind:'TEXT', name:file.name, mimeType:'text/plain', size:file.size, text:'test' } })
    }
    if (name === '/chat/turns') {
      const input = await request.json()
      assert.equal(input.workspaceId, turns ? project : 'default')
      if (++turns === 3) {
        assert.equal(input.conversationId, prior.id)
        assert.equal(input.attachments[0].text, 'test')
        assert.equal(input.modelId, 1)
        assert.equal(input.effort, 'high')
        assert.equal(input.messages[1].content, '以前的回答')
      }
      return Response.json({ code: 0, data: { conversationId: input.conversationId || String(turns).padStart(32,'0'), userMessageId: '101' } })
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
  wc.setBackgroundThrottling(false)
  const settle = async () => {
    await pause(240)
    await run("document.getAnimations().forEach(a => { if (isFinite(a.effect?.getComputedTiming().endTime)) a.finish() })")
    wc.invalidate()
    await pause(500)
  }
  wc.on('console-message', details => {
    if (details.level === 'error' && /TypeError|ReferenceError/.test(details.message)) console.error(details.message.slice(0, 250))
  })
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
    throw Error(await run(`JSON.stringify({messages:[...document.querySelectorAll('[data-chat-text]')].map(m=>m.textContent.slice(0,35)),editor:!!document.querySelector('[contenteditable=true]'),dialog:!!document.querySelector('[role=dialog]')})`))
  }
  const click = label => until(() => run(`(() => {
    const b = [...document.querySelectorAll("button")].find(b => b.innerText.includes("${label}") && !b.disabled)
    if (b) {b.click(); return true}
  })()`))
  wc.once('did-finish-load', async () => {
    await run("localStorage.setItem('cognia.access_token','test-only'); location.hash='/settings'")
    wc.once('did-finish-load', async () => {
      try {
        await until(() => run(`(() => {
          const button = document.querySelector('[aria-label="用户菜单"]')
          if (!button) return false
          button.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true}))
          return true
        })()`))
        await until(() => run(`(() => {
          const entry = [...document.querySelectorAll('[role=menuitem]')].find(b => b.innerText.includes('手机控制'))
          if (!entry) return false
          entry.click()
          return true
        })()`))
        await until(() => run("!![...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.includes('生成配对二维码')&&!b.disabled)"))
        assert(!await run("!!document.getElementById('mobile-workspace')"))
        assert(!await run("document.querySelector('[role=dialog]').innerText.includes('未归档')"))
        await click('生成配对二维码')
        await until(() => state?.qr && run("!!document.querySelector('.qr-host svg')"))
        let payload = state.qr
        if (process.env.COGNIA_QR_READER) {
          await settle()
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
          // A phone with a proxy configured must still reach local network addresses directly.
          env: { ...process.env, http_proxy: 'http://127.0.0.1:1', no_proxy: '' },
        })
        const originalPage = await run('location.hash')
        const exit = new Promise((resolve, reject) => {
          dart.once('error', reject)
          dart.once('exit', code => code === 0 ? resolve() : reject(Error('Dart failed ' + code)))
          createInterface({ input: dart.stdout }).on('line', async line => {
            try {
              if (/^\d{6}$/.test(line)) {
                assert(state?.phase === 'pending' && state.code === line)
                await click('验证码一致，允许连接')
                return
              }
              if (line === 'new-task') {
                assert.equal(await run('location.hash'), originalPage)
                await until(() => run(`(() => {
                  const done = [...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.trim()==='完成')
                  if (!done) return false
                  done.click()
                  return true
                })()`))
                // The mock API intentionally omits this in-progress task from
                // both lists. Each should still render exactly one live row.
                const id = '1'.padStart(32,'0')
                await until(() => run(`document.querySelectorAll('[data-conversation-id="${id}"] [aria-label="等待授权"]').length === 2`))
              } else if (line === 'open-history') {
                await run(`location.hash='/chat/${prior.id}'`)
                await until(() => run(`document.querySelector('[data-chat-text]')?.textContent.includes('以前的问题') && !!document.querySelector('[contenteditable=true]')`))
                await run("document.querySelector('[contenteditable=true]').focus()")
                await wc.insertText('保留我的草稿')
                await until(() => run("document.querySelector('[contenteditable=true]').textContent.includes('保留我的草稿')"))
              } else if (line === 'follow-up' || line === 'answered') {
                const expected = line === 'follow-up' ? '手机追加的任务' : '已完成'
                await until(() => run(`[...document.querySelectorAll('[data-chat-text]')].some(el => el.textContent.includes('${expected}'))`))
                assert(await run(`location.hash.endsWith('/chat/${prior.id}') && document.querySelectorAll('[data-message-id]').length === 4`))
                assert(await run("document.querySelector('[contenteditable=true]').textContent.includes('保留我的草稿')"))
              } else if (line === 'relay') {
                const poll = lastPoll
                const dropped = await direct(poll.url.replace(/poll$/, 'close'), { method: 'POST', headers: poll.headers })
                assert.equal(dropped.status, 204)
                await until(() => lastPoll.headers['X-Cognia-Desktop'] !== poll.headers['X-Cognia-Desktop'])
                assert.equal(lastPoll.headers['X-Cognia-Room'], poll.headers['X-Cognia-Room'])
              } else if (line === 'restart') {
                assert(state?.remember, 'Desktop did not save a persistent grant')
                const old = state.id
                await run("localStorage.setItem('cognia.access_token','test-only')")
                wc.reload()
                await until(() => state?.phase === 'active' && !state.reconnecting && state.id !== old)
              } else throw Error('Unknown test checkpoint')
              console.log('Verified desktop ' + line)
              dart.stdin.write('ready\n')
            } catch (e) { reject(e) }
          })
        })
        // Point both ends at this test's random Tomcat port.
        const qr = JSON.parse(payload)
        const endpoint = new URL(qr.api)
        assert.notEqual(endpoint.hostname, 'localhost')
        assert.equal(endpoint.pathname, '/api/v1')
        endpoint.port = process.env.TEST_RELAY_PORT
        dart.stdin.write(JSON.stringify({ ...qr, api: endpoint.href }) + '\n')
        await exit
        await until(() => !state)
        assert.equal(turns, 3)
        assert(guided)
        const dir = path.join(home,'.cognia','workspace')
        const files = fs.readdirSync(dir, { recursive: true }).filter(file => file.endsWith('phone.txt'))
        assert.equal(files.length, 1)
        assert.equal(fs.readFileSync(path.join(dir, files[0]), 'utf8'), 'from phone')
        console.log('PASS Electron + Spring Security + Dart: LAN fallback, pairing, resume, SSE, multiple workspaces, live sidebar and messages, draft, approval, upload, model, file, stop, revoke')
        app.quit()
      } catch (e) { console.error(e); app.exit(1) }
    })
    // Seed two extra workspaces in the disposable desktop profile before it reloads.
    await run("window.electronAPI.workspace('77', 'get')")
    const root = path.join(home, 'workspaces')
    const dir = path.join(root, fs.readdirSync(root)[0], '77')
    const folder = path.join(home, 'project')
    fs.mkdirSync(folder)
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ selected: 'default', entries: [
      { id: project, name: '测试项目', roots: [folder], access: 'ask' },
      { id: 'archived', name: '已归档', roots: [folder], access: 'ask', archived: true },
    ] }))
    wc.reload()
  })
})
app.once('will-quit', () => {
  dart?.kill()
  fs.rmSync(home, { recursive: true, force: true })
})
setTimeout(() => app.exit(2), 45000).unref()
require(path.resolve(process.env.COGNIA_TEST_ASAR || path.join(__dirname, '..'), 'dist-electron/main.cjs'))
