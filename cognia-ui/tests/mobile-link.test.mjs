import assert from 'node:assert/strict'
import test from 'node:test'
import { MobileLink, mobileAddresses } from '../electron/mobile-link.ts'

test('QR selects the desktop API, preserving remote paths and replacing loopback only', async () => {
  for (const [origin, expected] of [
    ['http://localhost:8080/api/v1', 'http://192.168.1.5:8080/api/v1'],
    ['http://127.0.0.1:9810/app/api/v1', 'http://192.168.1.5:9810/app/api/v1'],
    ['https://api.example.org:9443/team/api/v1', 'https://api.example.org:9443/team/api/v1'],
    ['http://10.2.1.8:8080/api/v1', 'http://10.2.1.8:8080/api/v1'],
  ]) {
    const calls = []
    let qr, probe, respond
    const pending = new Promise(resolve => { respond = resolve })
    const post = async (url, init) => {
      calls.push([url, init.headers])
      if (url.endsWith('/open')) return Response.json({ room: 'r'.repeat(43), desktop: 'd'.repeat(43) })
      if (url.endsWith('/call')) {
        probe = init.body
        return pending
      }
      if (url.endsWith('/poll') && probe) {
        const result = new Response('a'.repeat(36) + '.' + probe)
        probe = null
        return result
      }
      if (url.endsWith('/reply')) respond(new Response(init.body))
      if (url.endsWith('/poll')) return new Promise(resolve => {
        init.signal.addEventListener('abort', () => resolve(new Response(null, { status: 410 })))
      })
      return new Response(null, { status: 204 })
    }
    const link = new MobileLink(() => assert.fail(), status => { if (status?.qr) qr = JSON.parse(status.qr) }, new URL(origin), post)
    try {
      await link.open('192.168.1.5', '7', 'login-credential')
      assert.equal(qr.api, expected)
      assert.equal(qr.cognia, 2)
      assert(!JSON.stringify(qr).includes('login-credential'))
      assert(!JSON.stringify(qr).includes('d'.repeat(43)))
      assert.equal(calls[0][0], origin + '/mobile/open')
      assert.equal(calls[0][1].Authorization, 'Bearer login-credential')
      assert.equal(calls[1][0], expected + '/mobile/call')
      assert(!calls[1][1]['X-Cognia-Desktop'])
      for (const [url, headers] of calls.slice(1)) {
        assert(!headers.Authorization)
        if (!url.endsWith('/call')) {
          assert(url.startsWith(origin + '/mobile/'))
          assert.equal(headers['X-Cognia-Desktop'], 'd'.repeat(43))
        }
      }
      assert.throws(() => link.approve('unmatched'), /失效/)
    } finally { link.close() }
    assert.equal(calls.at(-1)[0], origin + '/mobile/close')
  }
})

test('remote control requires HTTPS on public hosts', () => {
  assert.equal(mobileAddresses(new URL('https://example.org/api/v1'))[0].name, '公网')
  assert.equal(mobileAddresses(new URL('http://192.168.1.6:8080/api/v1'))[0].name, '局域网')
  for (const host of ['example.org', '10.example.org', '127.example.org', '8.8.8.8'])
    assert.throws(() => mobileAddresses(new URL('http://' + host + '/api/v1')), /HTTPS/)
})

test('loopback advertising prioritizes Wi-Fi and skips container and VM adapters', () => {
  const adapter = address => [{ family: 'IPv4', address, internal: false }]
  const list = mobileAddresses(new URL('http://localhost:8080/api/v1'), {
    docker0: adapter('172.17.0.1'), 'br-12': adapter('10.0.0.1'), veth00: adapter('10.0.0.2'),
    'vEthernet (WSL)': adapter('172.28.0.1'), enp4s0: adapter('100.95.176.222'),
    wlo1: adapter('10.183.81.15'), tun0: adapter('10.1.1.2'),
  })
  assert.deepEqual(list.map(item => item.name), ['wlo1', 'enp4s0'])
})

test('unreachable or mismatched advertised backend never publishes a QR', async () => {
  const link = new MobileLink(() => assert.fail(), state => assert(!state), new URL('http://localhost:8080/api/v1'),
    async url => url.endsWith('/open') ? Response.json({ room: 'r'.repeat(43), desktop: 'd'.repeat(43) })
      : new Response(null, { status: 410 }))
  try { await assert.rejects(link.open('192.168.1.5', '7', 'access'), /自检失败.*192.168.1.5:8080/) }
  finally { link.close() }
})
