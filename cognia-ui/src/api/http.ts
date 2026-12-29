import axios, { type AxiosError, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios'
import { toast } from 'vue-sonner'
import type { ApiResponse, LoginResult } from '@/types/api'
import { clearTokens, getAccessToken, getRefreshToken, desktopSession } from '@/utils/token'

import { API_BASE as BASE_URL } from '@/lib/api-base'

export class ApiError extends Error {
  readonly code: number
  readonly status: number

  constructor(message: string, code = -1, status = 0) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

export const httpClient = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
})

httpClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = getAccessToken()
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

let refreshPromise: Promise<string> | null = null
let loggingOut = false

let lastRenewed: string | null = null
let renewalTimer: ReturnType<typeof setTimeout> | undefined

export function scheduleRenewal(seconds: number) {
  lastRenewed = null
  if (!desktopSession) return
  clearTimeout(renewalTimer)
  if (!seconds) return
  renewalTimer = setTimeout(() => {
    // If the machine is offline, the next request will retry on demand.
    const token = getAccessToken()
    if (token) void renew(token).catch(() => {})
  }, Math.max(1000, (seconds - Math.min(60, seconds / 5)) * 1000))
}

async function refreshAccessToken(): Promise<string> {
  const previous = getAccessToken()
  const refreshToken = getRefreshToken()
  let payload: LoginResult | null = null
  if (refreshToken) {
    const response = await axios.post<ApiResponse<LoginResult>>(
      `${BASE_URL}/auth/refresh`,
      { refreshToken },
      { timeout: 15000 },
    )
    payload = response.data?.data
  } else if (desktopSession && previous) {
    payload = await desktopSession.restore()
  }
  if (!payload?.accessToken) throw new ApiError('登录已过期，请重新登录', 40101, 401)
  const { useUserStore } = await import('@/stores/user')
  if (previous !== getAccessToken()) throw new ApiError('登录状态已变更')
  useUserStore().applyTokens(payload)
  lastRenewed = previous
  return payload.accessToken
}

function refreshOnce(): Promise<string> {
  if (!refreshPromise) {
    refreshPromise = refreshAccessToken().finally(() => {
      refreshPromise = null
    })
  }
  return refreshPromise
}

async function renew(previous: string): Promise<string> {
  const current = getAccessToken()
  if (!current) throw new ApiError('已退出登录', 40100, 401)
  if (previous !== current) {
    if (previous === lastRenewed) return current
    throw new ApiError('登录状态已变更')
  }
  try {
    return await refreshOnce()
  } catch (error) {
    const failure = normalizeError(error)
    if (current === getAccessToken() && (!desktopSession || failure.status === 401)) await forceLogout()
    throw failure
  }
}

// Streaming endpoints use fetch rather than the Axios interceptors. Retry only
// an unauthenticated response, before any event or output has been delivered.
export async function streamFetch(url: string, init: RequestInit) {
  const headers = new Headers(init.headers)
  const token = getAccessToken()
  if (token) headers.set('Authorization', 'Bearer ' + token)
  const response = await fetch(url, { ...init, headers })
  if (response.status !== 401 || !desktopSession || !token || init.signal?.aborted) return response
  headers.set('Authorization', 'Bearer ' + await renew(token))
  return fetch(url, { ...init, headers })
}

async function forceLogout(message = '登录已过期，请重新登录'): Promise<void> {
  if (loggingOut) return
  loggingOut = true
  clearTokens()
  try {
    const { useUserStore } = await import('@/stores/user')
    useUserStore().clearAuth()
    const { default: router } = await import('@/router')
    const current = router.currentRoute.value
    if (current.name !== 'SignIn') {
      await router.push({
        name: 'SignIn',
        query: current.fullPath && current.fullPath !== '/'
          ? { redirect: current.fullPath }
          : undefined,
      })
    }
    toast.warning(message)
  } finally {
    loggingOut = false
  }
}

function normalizeError(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (axios.isAxiosError(error)) {
    const axiosError = error as AxiosError<ApiResponse<unknown>>
    const payload = axiosError.response?.data
    const status = axiosError.response?.status ?? 0
    if (!axiosError.response) {
      return new ApiError(
        axiosError.code === 'ECONNABORTED' ? '请求超时，请稍后重试' : '无法连接服务器，请检查网络',
        -1,
        0,
      )
    }
    return new ApiError(payload?.message || `请求失败（HTTP ${status}）`, payload?.code ?? -1, status)
  }
  if (error instanceof Error) return new ApiError(error.message)
  return new ApiError('操作失败，请稍后重试')
}

type RetryableConfig = InternalAxiosRequestConfig & { _retry?: boolean }

const AUTH_ENDPOINTS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/register/code']

function isAuthEndpoint(url?: string): boolean {
  return !!url && AUTH_ENDPOINTS.some(endpoint => url.includes(endpoint))
}

httpClient.interceptors.response.use(
  response => response,
  async (error: unknown) => {
    if (!axios.isAxiosError(error)) {
      return Promise.reject(normalizeError(error))
    }
    const axiosError = error as AxiosError<ApiResponse<unknown>>
    const status = axiosError.response?.status
    const payload = axiosError.response?.data
    const config = axiosError.config as RetryableConfig | undefined
    const authEndpoint = isAuthEndpoint(config?.url)

    if (status === 401 && config && !authEndpoint) {
      const previous = String(config.headers.Authorization ?? '').replace(/^Bearer /, '')
      if (!config._retry && previous && (getRefreshToken() || desktopSession)) {
        config._retry = true
        config.headers.Authorization = 'Bearer ' + await renew(previous)
        return httpClient(config)
      }
      if (previous && previous === getAccessToken()) await forceLogout()
    }

    if (status === 401 && authEndpoint && payload?.code === 40104) {
      // ACCOUNT_DISABLED keeps its own message; no redirect is needed.
      return Promise.reject(normalizeError(error))
    }

    return Promise.reject(normalizeError(error))
  },
)

async function request<T>(config: AxiosRequestConfig): Promise<T> {
  const response = await httpClient.request<ApiResponse<T>>(config)
  if (response.status === 204 || (response.data as unknown) === '' || response.data == null) {
    return undefined as T
  }
  return response.data.data
}

export const http = {
  get<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
    return request<T>({ ...config, method: 'GET', url })
  },
  post<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
    return request<T>({ ...config, method: 'POST', url, data })
  },
  put<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
    return request<T>({ ...config, method: 'PUT', url, data })
  },
  patch<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
    return request<T>({ ...config, method: 'PATCH', url, data })
  },
  delete<T = void>(url: string, config?: AxiosRequestConfig): Promise<T> {
    return request<T>({ ...config, method: 'DELETE', url })
  },
}
