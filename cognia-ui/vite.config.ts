import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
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

  return {
    base: isDesktop && command === 'build' ? './' : '/',
    plugins: [
      vue(),
      tailwindcss(),
      s3ConsoleDevProxy(),
      ...(isDesktop
        ? electron([
            {
              entry: 'electron/main.ts',
              vite: {
                build: {
                  outDir: 'dist-electron',
                  emptyOutDir: false,
                  lib: {
                    entry: 'electron/main.ts',
                    formats: ['cjs'],
                    fileName: () => 'main.cjs',
                  },
                  rollupOptions: {
                    external: ['electron'],
                    output: { format: 'cjs' },
                  },
                },
              },
            },
            {
              entry: 'electron/preload.ts',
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
                  rollupOptions: {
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
      proxy: {
        // The browser calls /api/v1/... on the Vite origin and Vite forwards it
        // to Spring Boot, so no CORS handling is needed during development.
        '/api': {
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
