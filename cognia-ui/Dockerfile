# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.5.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
# This image has only the web build context. The full repo's pnpm build
# also type-checks Electron, which imports the server's prompt resources.
RUN pnpm exec vite build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
COPY docker/entrypoint.sh /docker-entrypoint.d/40-cognia-fix-permissions.sh
RUN chmod 755 /docker-entrypoint.d/40-cognia-fix-permissions.sh && chmod -R a+rX /usr/share/nginx/html
EXPOSE 80
