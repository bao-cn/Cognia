import { http } from './http'

export const scopeLabels = {
  'channels:read': '查看订阅、团队、可访问的频道及文档，读取 Markdown 和文本内容',
  'channels:write': '创建私密频道，修改频道名称和简介',
  'subscriptions:write': '订阅或取消订阅公开频道',
  'documents:upload': '创建文件夹并上传文件（包括向公开频道发布）',
}
export type Scope = keyof typeof scopeLabels

export interface McpConsent {
  clientId: string
  dynamic: boolean
  username: string
  clientName: string
  redirectUri: string
  scopes: Scope[]
}

export interface McpGrant {
  id: string
  clientName: string
  redirectUri: string
  scope: string
  expiresAt: number
}

export const mcpApi = {
  consent: (id: string) => http.get<McpConsent>(`/auth/mcp/consent/${id}`),
  decide: (id: string, username: string, allow: boolean, scopes: Scope[]) =>
    http.post<string>(`/auth/mcp/consent/${id}`, { username, allow, scopes }),
  grants: () => http.get<{ endpoint: string; grants: McpGrant[] }>('/auth/mcp/grants'),
  revoke: (id: string) => http.delete(`/auth/mcp/grants/${id}`),
}

// A third-party sign-in leaves the SPA. Only restore a local, opaque consent ticket.
const returnKey = 'cognia:mcp-return'
export function rememberConsent(path: unknown) {
  sessionStorage.removeItem(returnKey)
  if (typeof path === 'string' && /^\/oauth\/consent\?request=[\w-]{43}$/.test(path))
    sessionStorage.setItem(returnKey, path)
}
export function afterLogin() {
  const path = sessionStorage.getItem(returnKey)
  sessionStorage.removeItem(returnKey)
  return path && /^\/oauth\/consent\?request=[\w-]{43}$/.test(path) ? path : '/chat'
}
