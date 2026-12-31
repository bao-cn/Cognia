import { http } from './http'
import type { PageResult } from '@/types/api'
import type { Scope } from './mcp'

export type ClientType = 'PUBLIC' | 'CONFIDENTIAL'
export interface ConnectionGuide {
  resource: string
  authorizationEndpoint: string
  tokenEndpoint: string
  scopes: Scope[]
}
export interface ClientDraft {
  clientType: ClientType
  clientName: string
  redirectUris: string[]
  scopes: Scope[]
  enabled: boolean
  revision?: number
}
export interface OAuthClient extends ClientDraft {
  clientId: string
  revision: number
  expiresAt?: number | null
  grantCount: number
}
// Secrets are returned only by create/reset. Never put the response in the list cache.
export interface IssuedClient extends OAuthClient {
  clientSecret?: string
}
export interface ClientGrant {
  id: string
  username: string
  redirectUri: string
  scopes: Scope[]
  issuedAt: number
  expiresAt: number
}

const base = '/admin/oauth/clients'
export const oauthClients = {
  guide: () => http.get<ConnectionGuide>(`${base}/guide`),
  list: (page: number, keyword: string) =>
    http.get<PageResult<OAuthClient>>(base, { params: { page, size: 15, keyword } }),
  create: (draft: ClientDraft) => http.post<IssuedClient>(base, draft),
  resetSecret: (client: OAuthClient, revokeGrants: boolean) =>
    http.post<IssuedClient>(`${base}/${client.clientId}/reset-secret`, { revision: client.revision, revokeGrants }),
  update: (id: string, draft: ClientDraft) => http.put<OAuthClient>(`${base}/${id}`, draft),
  remove: (client: OAuthClient) =>
    http.delete(`${base}/${client.clientId}`, { params: { revision: client.revision } }),
  grants: (id: string, page: number, keyword: string) =>
    http.get<PageResult<ClientGrant>>(`${base}/${id}/grants`, { params: { page, size: 10, keyword } }),
  revoke: (id: string, grantId: string) => http.delete(`${base}/${id}/grants/${grantId}`),
  revokeAll: (id: string) => http.delete(`${base}/${id}/grants`),
}
