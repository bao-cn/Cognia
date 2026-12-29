import type { LoginResult } from '@/types/api'

interface DesktopSession {
  enroll(access: string, refresh: string): Promise<'saved' | 'unavailable' | 'memory'>
  restore(): Promise<LoginResult | null>
  forget(): Promise<void>
  updateAccess(token: string | null): void
}

export const desktopSession = import.meta.env.MODE === 'desktop'
  ? (window as Window & { electronAPI?: { session?: DesktopSession } }).electronAPI?.session
  : undefined
const ACCESS_TOKEN_KEY = 'cognia.access_token'
const REFRESH_TOKEN_KEY = 'cognia.refresh_token'
let access: string | null = null
let refresh: string | null = null

export function getAccessToken(): string | null {
  return desktopSession ? access : localStorage.getItem(ACCESS_TOKEN_KEY)
}

export function getRefreshToken(): string | null {
  return desktopSession ? refresh : localStorage.getItem(REFRESH_TOKEN_KEY)
}

export function setTokens(accessToken: string, refreshToken: string): void {
  if (desktopSession) {
    access = accessToken
    refresh = refreshToken || null
    desktopSession.updateAccess(access)
    return
  }
  localStorage.setItem(ACCESS_TOKEN_KEY, accessToken)
  localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken)
}

// One-time migration of the previous client's browser storage.
export function takeLegacySession() {
  const accessToken = localStorage.getItem(ACCESS_TOKEN_KEY)
  const refreshToken = localStorage.getItem(REFRESH_TOKEN_KEY)
  clearTokens()
  return { accessToken, refreshToken }
}

export function clearTokens(): void {
  access = refresh = null
  desktopSession?.updateAccess(null)
  localStorage.removeItem(ACCESS_TOKEN_KEY)
  localStorage.removeItem(REFRESH_TOKEN_KEY)
}
