// Run only against a disposable local stack with a fresh test admin and S3.
// See docs/MCP.md. No mock routes, pre-issued tokens or database access.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { UnauthorizedError, refreshAuthorization } from '@modelcontextprotocol/sdk/client/auth.js'
import { InvalidClientError, InvalidGrantError } from '@modelcontextprotocol/sdk/server/auth/errors.js'

const origin = 'http://127.0.0.1:18080'
const ui = 'http://localhost:15173'
const resource = new URL('/mcp', origin)
const account = 'e2eadmin'
const password = process.env.MCP_TEST_PASSWORD
assert(password, 'Set MCP_TEST_PASSWORD for the disposable e2eadmin account')
const { chromium } = createRequire(import.meta.url)('playwright')
const scopes = ['channels:read', 'channels:write', 'subscriptions:write', 'documents:upload']
const tools = ['list_subscriptions', 'list_teams', 'list_channels', 'get_channel', 'list_documents',
  'read_document', 'subscribe_channel', 'unsubscribe_channel', 'create_channel', 'update_channel',
  'create_folder', 'upload_file']
const run = randomUUID().slice(0, 8)
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN })
const page = await browser.newPage({ locale: 'zh-CN', reducedMotion: 'reduce' })
page.setDefaultTimeout(15000)
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const dialog = page.getByRole('dialog').last()
const clients = '/admin/oauth/clients'
let session
let callback
const receiver = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  if (!callback || url.pathname !== '/callback' || url.searchParams.get('state') !== callback.state)
    return res.writeHead(400).end()
  callback.code = url.searchParams.get('code')
  res.writeHead(200, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).end('OK')
})

async function site(path, method = 'GET', body) {
  const response = await fetch(origin + '/api/v1' + path, {
    method, headers: { Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result = await response.json()
  assert(response.ok && result.code === 0, method + ' ' + path.split('?')[0] + ' HTTP ' + response.status)
  return result.data
}

async function login() {
  await page.locator('#account').fill(account)
  await button('下一步').click()
  assert.equal(new URL(page.url()).origin, ui)
  await page.locator('#password').fill(password)
  await page.locator('button[type=submit]').click()
  await page.waitForURL(ui + '/oauth/consent?**')
  session = await page.evaluate(() => localStorage.getItem('cognia.access_token'))
  assert.equal((await site('/auth/me')).username, account)
  const legal = page.locator('#legal-consent')
  if ((await site('/legal/consent')).requiresConsent) {
    await legal.click()
    await button('同意并继续').click()
    await legal.waitFor({ state: 'hidden' })
  }
}

function newClient() {
  return new Client({ name: 'cognia-e2e', version: '1.0.0' })
}

async function authorize(app, redirect, readOnly = false) {
  const state = randomUUID()
  const flow = {
    info: app && { client_id: app.clientId, client_secret: app.clientSecret },
    redirectUrl: redirect,
    clientMetadata: {
      client_name: 'MCP E2E ' + run, redirect_uris: [redirect],
      token_endpoint_auth_method: app?.clientSecret ? 'client_secret_basic' : 'none',
      response_types: ['code'], grant_types: ['authorization_code', 'refresh_token'],
    },
    state: () => state,
    clientInformation: () => flow.info,
    tokens: () => flow.pair,
    saveTokens: tokens => { flow.pair = tokens },
    codeVerifier: () => flow.verifier,
    saveCodeVerifier: verifier => { flow.verifier = verifier },
    redirectToAuthorization: url => { flow.url = url },
    saveDiscoveryState: data => { flow.discovery = data },
    discoveryState: () => flow.discovery,
  }
  if (!app) flow.saveClientInformation = info => { flow.info = info }
  const transport = new StreamableHTTPClientTransport(resource, { authProvider: flow })
  await assert.rejects(newClient().connect(transport), UnauthorizedError)
  assert.equal(flow.url.origin, origin)
  assert.equal(flow.url.searchParams.get('code_challenge_method'), 'S256')
  assert(!flow.url.searchParams.has('client_secret'))
  assert.equal(flow.url.searchParams.get('resource'), resource.href)
  assert.equal(flow.discovery.authorizationServerMetadata.issuer, origin)
  callback = { state }
  const response = await page.goto(flow.url.href, { waitUntil: 'domcontentloaded' })
  assert.equal(response.status(), 200, 'authorization request')
  assert.equal(new URL(page.url()).origin, ui)
  if (!session) await login()
  await page.getByText(flow.info.client_id, { exact: true }).waitFor()
  const boxes = page.locator('main [role=checkbox]')
  assert.equal(await boxes.count(), readOnly ? 1 : scopes.length)
  for (const box of await boxes.all()) {
    if (!readOnly && await box.getAttribute('aria-checked') === 'false') await box.click()
  }
  await button('允许所选权限').click()
  await page.waitForURL(redirect + '?**')
  assert(callback.code, 'Missing code or state mismatch')
  await transport.finishAuth(callback.code)
  callback = null
  assert.deepEqual(flow.pair.scope.split(' ').sort(), readOnly ? ['channels:read'] : [...scopes].sort())
  assert(flow.pair.access_token && flow.pair.refresh_token)
  assert.equal(!!flow.info.client_secret, !!app?.clientSecret)
  return flow
}

async function connect(pair, action) {
  // No automatic re-auth here: observe 401/403 from the precise token under test.
  const client = newClient()
  try {
    await client.connect(new StreamableHTTPClientTransport(resource, {
      requestInit: { headers: { Authorization: 'Bearer ' + pair.access_token } },
    }))
    return await action(client)
  } finally { await client.close() }
}

async function refresh(flow) {
  return refreshAuthorization(origin, {
    metadata: flow.discovery.authorizationServerMetadata, clientInformation: flow.info,
    refreshToken: flow.pair.refresh_token, resource,
  })
}

async function rotate(flow) {
  const previous = flow.pair
  flow.pair = await refresh(flow)
  assert(flow.pair.access_token !== previous.access_token && flow.pair.refresh_token !== previous.refresh_token)
  await assert.rejects(connect(previous, c => c.listTools()), { code: 401 })
  await connect(flow.pair, c => c.ping())
  // Present the now invalid access token with the current refresh token.
  // The SDK must recover from a real 401 without another browser redirect.
  const current = flow.pair
  flow.pair = { ...current, issuer: previous.issuer, access_token: previous.access_token }
  const client = newClient()
  try {
    await client.connect(new StreamableHTTPClientTransport(resource, { authProvider: flow }))
    await client.listTools()
    assert(flow.pair.access_token !== previous.access_token && flow.pair.refresh_token !== current.refresh_token)
  } finally { await client.close() }
}

async function revoked(flow) {
  await assert.rejects(connect(flow.pair, c => c.listTools()), { code: 401 })
  await assert.rejects(refresh(flow), InvalidGrantError)
}

async function exercise(client, slug, publicId) {
  const names = (await client.listTools()).tools.map(t => t.name)
  assert.deepEqual(names.sort(), [...tools].sort())
  async function call(name, args = {}) {
    const result = await client.callTool({ name, arguments: args })
    assert(!result.isError, name + ' failed')
    const text = result.content[0].text
    return name === 'read_document' ? text : JSON.parse(text)
  }
  assert(Array.isArray(await call('list_teams')))
  await call('subscribe_channel', { channelId: publicId })
  assert((await call('list_subscriptions')).some(c => c.id === publicId))
  await call('unsubscribe_channel', { channelId: publicId })
  assert(!(await call('list_subscriptions')).some(c => c.id === publicId))
  const { id: channelId } = await call('create_channel', { name: slug, slug })
  await call('update_channel', { channelId, name: 'Renamed', description: 'E2E' })
  assert.equal((await call('get_channel', { channelId })).channel.name, 'Renamed')
  assert((await call('list_channels')).some(c => c.id === channelId))
  const { id: folderId } = await call('create_folder', { channelId, name: 'files' })
  const contentBase64 = Buffer.from('Cognia 测试 ' + slug).toString('base64')
  const { id: documentId } = await call('upload_file', { channelId, folderId, filename: 'test.txt', contentBase64 })
  assert((await call('list_documents', { channelId, folderId })).some(d => d.id === documentId))
  assert.equal(await call('read_document', { channelId, documentId }), 'Cognia 测试 ' + slug)
  for (const name of ['chat', 'list_models']) {
    await assert.rejects(client.callTool({ name, arguments: {} }), { code: -32602 })
  }
}

async function reset(app, revoke) {
  await page.goto(ui + '/console/system/oauth-apps', { waitUntil: 'domcontentloaded' })
  await button('重置密钥', page.locator('article').filter({ hasText: app.clientId })).click()
  if (revoke) await dialog.getByRole('checkbox').click()
  await button(revoke ? '重置密钥并撤销全部授权' : '确认重置密钥', dialog).click()
  await button('显示', dialog).click()
  const [id, secret] = await dialog.locator('code').allTextContents()
  assert.equal(id, app.clientId)
  assert(secret?.startsWith('cog_mcp_cs_') && secret !== app.clientSecret)
  await button('已保存密钥，关闭', dialog).click()
  await dialog.waitFor({ state: 'hidden' })
  assert(!(await page.content()).includes(secret))
  app.clientSecret = secret
}

async function main() {
  receiver.listen(0, '127.0.0.1')
  await once(receiver, 'listening')
  const redirect = 'http://127.0.0.1:' + receiver.address().port + '/callback'
  const draft = { clientName: 'E2E ' + run, redirectUris: [redirect], scopes, enabled: true }
  const pub = await authorize(null, redirect)
  console.log('PASS public dynamic registration, browser login, PKCE and consent')
  const { id } = await site('/channels', 'POST', {
    ownerType: 'USER', name: 'E2E ' + run, slug: 'pub-' + run, isPublic: true,
  })
  await connect(pub.pair, client => exercise(client, 'public-' + run, id))
  await rotate(pub)
  const grants = await site('/auth/mcp/grants')
  const grant = grants.grants.find(g => g.redirectUri === redirect && g.clientName === pub.clientMetadata.client_name)
  assert(grant, 'Grant missing from user settings')
  await site('/auth/mcp/grants/' + grant.id, 'DELETE')
  await revoked(pub)
  console.log('PASS public tools, refresh rotation, user revocation')

  const app = await site(clients, 'POST', { ...draft, clientType: 'CONFIDENTIAL' })
  assert(app.clientSecret && app.clientId)
  const conf = await authorize(app, redirect)
  await connect(conf.pair, client => exercise(client, 'server-' + run, id))
  await rotate(conf)
  console.log('PASS confidential PKCE, Basic authentication, tools and refresh rotation')
  await reset(app, false)
  await assert.rejects(refresh(conf), InvalidClientError)
  await connect(conf.pair, c => c.ping())
  conf.info.client_secret = app.clientSecret
  await rotate(conf)
  console.log('PASS reset preserves grants, old secret rejected, new secret refreshes')
  await reset(app, true)
  conf.info.client_secret = app.clientSecret
  await revoked(conf)
  console.log('PASS reset and revoke all grants')
  const again = await authorize(app, redirect)
  const revoke = await fetch(origin + '/api/v1/oauth2/revoke', {
    method: 'POST', body: new URLSearchParams({
      client_id: app.clientId, client_secret: app.clientSecret, token: again.pair.access_token,
    }),
  })
  assert.equal(revoke.status, 200)
  await revoked(again)
  console.log('PASS reauthorization with new secret and OAuth revocation')

  const limited = await site(clients, 'POST', { ...draft, clientType: 'PUBLIC', scopes: ['channels:read'] })
  assert(!limited.clientSecret)
  const read = await authorize(limited, redirect, true)
  await connect(read.pair, async c => {
    assert.deepEqual((await c.listTools()).tools.map(t => t.name).sort(), tools.slice(0, 6).sort())
    await assert.rejects(c.callTool({ name: 'create_channel', arguments: {} }), { code: 403 })
  })
  await site(clients + '/' + limited.clientId + '/grants', 'DELETE')
  await revoked(read)
  console.log('PASS pre-registered public client, scope enforcement and administrator revocation')
}

try {
  await main()
} catch (e) {
  // Never dump callback URLs, HTTP bodies, credential values or browser traces.
  console.error('FAIL', e.name, e.code ?? '', e.message.split('\n')[0].replace(/https?:\S+/g, '[URL]'))
  console.error(e.stack.split('\n').filter(s => s.includes('mcp-oauth-live.mjs')).slice(0, 3).join('\n'))
  process.exitCode = 1
} finally {
  receiver.close()
  await browser.close()
}
