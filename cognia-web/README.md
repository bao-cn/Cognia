# Cognia Web

Cognia 产品宣传页 / 下载入口，使用 Next.js App Router 构建，静态导出，可直接部署到任意静态服务器或 Nginx。

## 本地开发

```bash
cd cognia-web
npm install
cp .env.example .env.local
npm run dev
```

默认地址：<http://localhost:3000>

## 生产构建

```bash
npm run build
```

构建结果是 `out/` 目录。`next.config.ts` 已配置：

- `output: "export"`：纯静态导出
- `trailingSlash: true`：目录式 URL，适合 Nginx
- `images.unoptimized: true`：静态导出兼容

## 环境变量

复制 `.env.example` 为 `.env.local`，至少修改：

| 变量 | 说明 |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | 正式域名，用于 canonical、sitemap、robots 和 OG 元数据 |
| `NEXT_PUBLIC_APP_URL` | 产品应用地址，预留给“在线体验”入口 |
| `NEXT_PUBLIC_GITHUB_URL` | GitHub 仓库地址，默认 `https://github.com/bao-cn/Cognia` |

> 上线前务必把 `NEXT_PUBLIC_SITE_URL` 改成真实域名（不要带结尾斜杠），否则 canonical 和 sitemap 会指向默认值。

## SEO

- 完整 Metadata：title template、description、keywords、canonical、Open Graph、Twitter Card
- `app/sitemap.ts` 生成 `sitemap.xml`
- `app/robots.ts` 生成 `robots.txt`
- `app/manifest.ts` 生成 Web App Manifest
- JSON-LD：`SoftwareApplication`、`WebSite`、`FAQPage`
- 语义化标题层级、FAQ 使用原生 `<details>`，内容对爬虫可见
- OG 图片：`public/og.png`（1200×630）

部署后建议提交到：

- [Google Search Console](https://search.google.com/search-console)
- [Bing Webmaster Tools](https://www.bing.com/webmasters)

## Docker 部署

```bash
docker compose up -d --build
```

默认映射到 `http://服务器地址:8088`。如需改用正式域名，在 `.env` 中设置 `NEXT_PUBLIC_SITE_URL` 后重新构建。

## Nginx

`nginx.conf` 已包含：

- `try_files` 静态路由回退
- gzip
- 静态资源长缓存
- `X-Content-Type-Options`、`Referrer-Policy` 等安全响应头

也可以不使用 Docker，直接把 `out/` 上传到服务器，将 Nginx `root` 指向该目录即可。

## 目录

```text
app/            页面、Metadata、sitemap、robots、manifest
components/     页面区块与产品预览组件
lib/            站点配置与 FAQ 数据
public/         Logo、favicon、OG 图片
```
