// Keep command-line input as data, never interpolate a backend URL into a shell.
const { execFileSync } = require('node:child_process')
const args = process.argv.slice(2)
let endpoint = process.env.COGNIA_DESKTOP_API_URL?.trim()
const packaging = []
let buildOnly = false
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--build-only') buildOnly = true
  else if (args[i] === '--api-url' || args[i].startsWith('--api-url=')) {
    endpoint = args[i] === '--api-url' ? args[++i] : args[i].slice(10)
    if (!endpoint?.trim()) throw Error('Missing --api-url value')
  } else if (args[i] !== '--') packaging.push(args[i])
}
const url = new URL(endpoint || 'http://localhost:8080/api/v1')
if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
  throw Error('Provide an HTTP(S) API prefix without credentials, query or fragment')
if (url.pathname === '/') url.pathname = '/api/v1'
process.env.COGNIA_DESKTOP_API_URL = url.href.replace(/\/+$/, '')
const run = (...args) => execFileSync(process.execPath, [process.env.npm_execpath, 'exec', ...args], { stdio: 'inherit' })
run('vue-tsc', '-b')
run('vite', 'build', '--mode', 'desktop')
if (!buildOnly) run('electron-builder', ...packaging)
