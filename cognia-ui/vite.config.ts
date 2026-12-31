import { cpSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig, loadEnv } from 'vite'
import electron from 'vite-plugin-electron'

function s3ConsoleDevProxy() {
  return {
    name: 'cognia-s3-console-proxy',
    configureServer(server: any) {
      server.middlewares.use(async (req: any, res: any, next: any) => {
        if (req.url === '/s3-console' || req.url === '/s3-console/') {
          try {
            const upstream = await fetch('http://127.0.0.1:9001/')
            let html = await upstream.text()
            html = html.replace('<base href="/" />', '<base href="/s3-console/" />')
            res.statusCode = 200
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.end(html)
          } catch {
            res.statusCode = 502
            res.end('S3 console unavailable')
          }
          return
        }
        next()
      })
    },
  }
}

export default defineConfig(({ command, mode }) => {
  const isDesktop = mode === 'desktop'
  const env = loadEnv(mode, process.cwd(), ['VITE_', 'COGNIA_DESKTOP_'])
  const api = (env.COGNIA_DESKTOP_API_URL || env.VITE_API_BASE_URL || 'http://localhost:8080/api/v1')
    .trim().replace(/\/+$/, '')
  if (isDesktop) {
    const url = new URL(api)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      throw new Error('桌面 API 地址应为完整的 HTTP(S) 接口前缀，不能包含凭据、查询或锚点')
  }

  return {
    define: isDesktop ? { 'import.meta.env.VITE_API_BASE_URL': JSON.stringify(api) } : {},
    base: isDesktop && command === 'build' ? './' : '/',
    plugins: [
      vue(),
      tailwindcss(),
      s3ConsoleDevProxy(),
      ...(isDesktop
        ? electron([
            // The plugin's entry shortcut would merge its ESM default into
            // lib.formats and write both formats to the same .cjs file.
            {
              vite: {
                plugins: [{
                  name: 'desktop-diagram-engines',
                  writeBundle() {
                    const fromMarkdown = createRequire(createRequire(import.meta.url).resolve('@stream-markdown/mermaid'))
                    const dir = 'dist-electron/engines'
                    mkdirSync(dir, { recursive:true })
                    cpSync('electron/vendor/drawio', dir+'/drawio', {recursive:true})
                    cpSync(fromMarkdown.resolve('mermaid/dist/mermaid.min.js'), dir+'/mermaid.min.js')
                    cpSync(fromMarkdown.resolve('mermaid/LICENSE'), dir+'/mermaid.LICENSE')
                  },
                }],
                define: { __COGNIA_DESKTOP_API__: JSON.stringify(api) },
                build: {
                  outDir: 'dist-electron',
                  emptyOutDir: false,
                  lib: {
                    entry: 'electron/main.ts',
                    formats: ['cjs'],
                    fileName: () => 'main.cjs',
                  },
                  rolldownOptions: {
                    external: ['electron'],
                    output: { format: 'cjs' },
                  },
                },
              },
            },
            {
              onstart(args) {
                args.reload()
              },
              vite: {
                build: {
                  outDir: 'dist-electron',
                  emptyOutDir: false,
                  lib: {
                    entry: 'electron/preload.ts',
                    formats: ['cjs'],
                    fileName: () => 'preload.cjs',
                  },
                  rolldownOptions: {
                    external: ['electron'],
                    output: { format: 'cjs' },
                  },
                },
              },
            },
          ])
        : []),
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 5173,
      // Packaged Office runtimes contain thousands of files unrelated to HMR.
      watch: { ignored: ['**/release/**', '**/.office-runtime/**', '**/dist-electron/**'] },
      proxy: {
        // The browser calls /api/v1/... on the Vite origin and Vite forwards it
        // to Spring Boot, so no CORS handling is needed during development.
        '^/(api/|mcp(?:[?]|$)|[.]well-known/oauth-)': {
          target: process.env.VITE_PROXY_TARGET || 'http://localhost:8080',
          changeOrigin: true,
        },
        '/s3-console': {
          target: 'http://127.0.0.1:9001',
          changeOrigin: true,
          rewrite: path => path.replace(/^\/s3-console/, ''),
          headers: { 'X-Forwarded-Prefix': '/s3-console' },
          configure: (proxy: any) => {
            proxy.on('proxyRes', (proxyRes: any) => {
              delete proxyRes.headers['x-frame-options']
              delete proxyRes.headers['content-security-policy']
            })
          },
        },
      },
    },
  }
})
