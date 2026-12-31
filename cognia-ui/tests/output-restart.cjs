// Run with Node 24 after pnpm build:desktop. Only the local profile is shared
// between the process saving the cards and the Electron instance reading them.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { setTimeout: pause } = require('node:timers/promises')
const conversation = '1234567890abcdef1234567890abcdef'
const started = 1789012345678
const account = '77'

async function seed(home) {
  const { conversationFolder, registerOutput, persistOutputs } = await import('../electron/local-files.ts')
  const key = createHash('sha256').update('http://localhost:8080/api/v1').digest('hex').slice(0, 16)
  const dir = path.join(home, 'workspaces', key, account)
  const base = path.join(home, '.cognia', 'workspace')
  fs.mkdirSync(base, { recursive: true })
  const root = await conversationFolder(base, dir, conversation)
  const ids = new Map()
  for (const name of ['chart.png', 'notes.txt']) {
    const file = path.join(root, name)
    if (name.endsWith('.png')) fs.copyFileSync(path.join(__dirname, '../public/logo.png'), file)
    else fs.writeFileSync(file, 'notes')
    await registerOutput(file, account, ids)
  }
  await persistOutputs(dir, { conversation, started }, { id: 'default', roots: [root] }, account, ids)
  const broken = createHash('sha256').update(JSON.stringify([conversation, started - 1])).digest('hex')
  fs.writeFileSync(path.join(dir, 'outputs', broken + '.json'), '{')
}

if (!process.versions.electron) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cognia-cards-')))
  seed(home).then(() => {
    const result = spawnSync(require('electron'), [__filename, home], { stdio: 'inherit', timeout: 30000 })
    assert.equal(result.status, 0)
  }).finally(() => fs.rmSync(home, { recursive: true, force: true }))
} else {
  const { app, session } = require('electron')
  const home = process.argv.at(-1)
  for (const key of ['home', 'userData', 'temp']) app.setPath(key, home)
  delete process.env.VITE_DEV_SERVER_URL
  const user = { id: account, username: 'tester', roles: [{ code: 'ADMIN' }], permissions: ['chat:use', 'chat:read'] }
  const chat = { id: conversation, workspaceId: 'default', title: '卡片恢复', channelIds: [] }
  const data = {
    '/auth/me': user, '/profiles/me': { ...user, teams: [], channels: [] },
    '/settings/public': { siteName: 'Cognia', defaultLanguage: 'zhCn' },
    '/chat/conversations': [chat],
    ['/chat/conversations/' + conversation]: { ...chat, messages: [
      { id: '0', role: 'assistant', content: '其他轮次', metrics: {
        execution: { started: started - 1, end: 90, events: [
          { kind: 'tool', name: 'write_file', round: 1, start: 0, end: 50, status: 'done' },
        ] },
      } },
      { id: '1', role: 'user', content: '文件' },
      { id: '2', role: 'assistant', content: '![预览](./chart.png)', metrics: {
        execution: { userMessageId: '1', started, end: 100, events: [] },
      } },
    ] },
  }
  app.whenReady().then(() => {
    for (const protocol of ['http', 'https']) session.defaultSession.protocol.handle(protocol, request => {
      const name = new URL(request.url).pathname.replace('/api/v1', '')
      return Response.json({ code: 0, data: data[name] ?? [] })
    })
  })
  app.once('browser-window-created', (_, win) => {
    win.show = () => {}
    const wc = win.webContents
    wc.once('did-finish-load', async () => {
      await wc.executeJavaScript("localStorage.setItem('cognia.access_token','test-only'); location.hash='/chat/" + conversation + "'")
      wc.once('did-finish-load', async () => {
        try {
          for (let i = 0; i < 120; i++) {
            if (await wc.executeJavaScript(`document.querySelectorAll('[data-output-file]').length === 2 &&
              document.querySelector('[data-chat-text] img[src^="data:image/png"]')?.naturalWidth > 0`)) {
              console.log('PASS cold start: restored two local cards and inline PNG')
              return app.quit()
            }
            await pause(100)
          }
          throw Error(await wc.executeJavaScript('document.body.innerText.slice(-350)'))
        } catch (e) { console.error(e); app.exit(1) }
      })
      wc.reload()
    })
  })
  setTimeout(() => app.exit(2), 25000).unref()
  const bundle = process.env.COGNIA_TEST_ASAR || path.resolve(__dirname, '..')
  require(path.join(bundle, 'dist-electron/main.cjs'))
}
