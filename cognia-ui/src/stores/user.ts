import { defineStore } from 'pinia'
import { authApi } from '@/api'
import type { LoginPayload, LoginResult, RegisterPayload, SendCodeResult, UserProfile } from '@/types/api'
import { toast } from 'vue-sonner'
import { scheduleRenewal } from '@/api/http'
import { desktopSession, takeLegacySession, clearTokens, getAccessToken, getRefreshToken, setTokens } from '@/utils/token'

interface UserState {
  accessToken: string | null
  refreshToken: string | null
  profile: UserProfile | null
  restoreFailed: boolean
  initialized: boolean
  loading: boolean
}

export const useUserStore = defineStore('user', {
  state: (): UserState => ({
    accessToken: getAccessToken(),
    refreshToken: getRefreshToken(),
    profile: null,
    restoreFailed: false,
    initialized: false,
    loading: false,
  }),

  getters: {
    isLoggedIn: state => Boolean(state.accessToken),
    roles: state => state.profile?.roles?.map(role => role.code) ?? [],
    permissions: state => state.profile?.permissions ?? [],
    isAdmin(): boolean {
      return this.roles.includes('ADMIN')
    },
    displayName: state => state.profile?.nickname || state.profile?.username || '未登录',
    avatar: state => state.profile?.avatar || '/logo.png',
  },

  actions: {
    async finishLogin(result: LoginResult) {
      if (desktopSession) {
        const state = await desktopSession.enroll(result.accessToken, result.refreshToken).catch(() => 'unavailable')
        if (state !== 'saved') toast.warning('无法安全保存登录凭据，本次关闭客户端后需重新登录')
        if (state !== 'unavailable') result = { ...result, refreshToken: '' }
      }
      this.applyTokens(result)
      this.initialized = true
    },

    applyTokens(result: LoginResult) {
      this.restoreFailed = false
      setTokens(result.accessToken, result.refreshToken)
      this.accessToken = result.accessToken
      this.refreshToken = result.refreshToken || null
      if (result.user) this.setProfile(result.user)
      scheduleRenewal(result.expiresIn)
    },

    setProfile(profile: UserProfile | null) {
      this.profile = profile
    },

    hasRole(role: string): boolean {
      return this.roles.includes(role.toUpperCase())
    },

    hasPermission(permission: string): boolean {
      // ADMIN is a super role: the backend always grants it every permission.
      return this.isAdmin || this.permissions.includes(permission)
    },

    async login(payload: LoginPayload): Promise<UserProfile> {
      this.loading = true
      try {
        const result: LoginResult = await authApi.login(payload)
        await this.finishLogin(result)
        return result.user
      } finally {
        this.loading = false
      }
    },

    async loginTwoFactor(payload: import('@/types/api').LoginTwoFactorPayload): Promise<UserProfile> {
      this.loading = true
      try {
        const result: LoginResult = await authApi.loginTwoFactor(payload)
        await this.finishLogin(result)
        return result.user
      } finally {
        this.loading = false
      }
    },

    async loginEmailCode(payload: import('@/types/api').LoginEmailCodePayload): Promise<UserProfile> {
      this.loading = true
      try {
        const result: LoginResult = await authApi.loginEmailCode(payload)
        await this.finishLogin(result)
        return result.user
      } finally {
        this.loading = false
      }
    },

    async register(payload: RegisterPayload): Promise<UserProfile> {
      return authApi.register(payload)
    },

    async sendRegisterCode(email: string, turnstileToken?: string): Promise<SendCodeResult> {
      return authApi.sendRegisterCode(email, turnstileToken)
    },

    async fetchProfile(): Promise<UserProfile> {
      const profile = await authApi.me()
      this.setProfile(profile)
      return profile
    },

    async restoreSession(): Promise<void> {
      if (this.initialized && !this.restoreFailed) return
      this.loading = true
      try {
        if (desktopSession) {
          const legacy = takeLegacySession()
          const result = await desktopSession.restore()
          if (result) this.applyTokens(result)
          else if (legacy.refreshToken) {
            await this.finishLogin(await authApi.refresh(legacy.refreshToken))
          } else if (legacy.accessToken) {
            this.accessToken = legacy.accessToken
            setTokens(this.accessToken, '')
            await this.fetchProfile()
          }
        } else if (!this.accessToken && this.refreshToken) {
          this.applyTokens(await authApi.refresh(this.refreshToken))
        } else if (this.accessToken) {
          await this.fetchProfile()
        }
        this.restoreFailed = false
      } catch (error) {
        this.clearAuth()
        this.restoreFailed = !!desktopSession && (error as { status?: number }).status !== 401
      } finally {
        this.initialized = true
        this.loading = false
      }
    },

    async logout(): Promise<void> {
      if (desktopSession) {
        const access = this.accessToken
        const device = !this.refreshToken
        this.clearAuth()
        await desktopSession.forget().catch(() => toast.error('无法移除本机凭据，请检查应用存储权限'))
        if (device || !access) return
        await authApi.logout(access).catch(() => {})
        return
      }
      try {
        if (this.accessToken) await authApi.logout()
      } catch {
        // Clear the local session even if the server is unavailable.
      } finally {
        this.clearAuth()
      }
    },

    clearAuth(): void {
      scheduleRenewal(0)
      this.restoreFailed = false
      this.accessToken = null
      this.refreshToken = null
      this.profile = null
      this.initialized = true
      clearTokens()
    },
  },
})
