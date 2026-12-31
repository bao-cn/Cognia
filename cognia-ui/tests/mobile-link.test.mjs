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
    let qr
    const post = async (url, init) => {
      calls.push([url, init.headers])
      if (url.endsWith('/open')) return Response.json({ room: 'r'.repeat(43), desktop: 'd'.repeat(43) })
      if (url.endsWith('/poll')) return new Promise(resolve => {
        init.signal.addEventListener('abort', () => resolve(new Response(null, { status: 410 })))
      })
      return new Response(null, { status: 204 })
    }
    const link = new MobileLink(() => assert.fail(), status => { if (status?.qr) qr = JSON.parse(status.qr) }, new URL(origin), post)
    try {
      await link.open('192.168.1.5', '7', 'default', 'login-credential')
      assert.equal(qr.api, expected)
      assert.equal(qr.cognia, 2)
      assert(!JSON.stringify(qr).includes('login-credential'))
      assert(!JSON.stringify(qr).includes('d'.repeat(43)))
      assert.equal(calls[0][0], origin + '/mobile/open')
      assert.equal(calls[0][1].Authorization, 'Bearer login-credential')
      assert.equal(calls[1][0], origin + '/mobile/poll')
      assert(!calls[1][1].Authorization)
      assert.throws(() => link.approve('unmatched'), /失效/)
    } finally { link.close() }
    assert.equal(calls[2][0], origin + '/mobile/close')
  }
})

test('remote control requires HTTPS on public hosts', () => {
  assert.equal(mobileAddresses(new URL('https://example.org/api/v1'))[0].name, '公网')
  assert.equal(mobileAddresses(new URL('http://192.168.1.6:8080/api/v1'))[0].name, '局域网')
  for (const host of ['example.org', '10.example.org', '127.example.org', '8.8.8.8'])
    assert.throws(() => mobileAddresses(new URL('http://' + host + '/api/v1')), /HTTPS/)
})
