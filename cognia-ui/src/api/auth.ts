import { http } from './http'
import type {
  AvailabilityResult,
  LoginEmailCodePayload,
  LoginOptions,
  LoginPayload,
  LoginResult,
  LoginTwoFactorPayload,
  PasswordResetPayload,
  RegisterPayload,
  SendCodeResult,
  UserProfile,
} from '@/types/api'

export interface LoginDevice {
  id: string
  name: string
  ip: string
  mobile: boolean
  current: boolean
  loginTime?: number
  lastActiveTime?: number
}

export const authApi = {
  devices: () => http.get<LoginDevice[]>('/auth/devices'),
  revokeDevice: (id: string) => http.delete('/auth/devices/' + encodeURIComponent(id)),
  sendRegisterCode(email: string, turnstileToken?: string): Promise<SendCodeResult> {
    return http.post<SendCodeResult>('/auth/register/code', { email, turnstileToken })
  },
  checkEmail(email: string): Promise<AvailabilityResult> {
    return http.get<AvailabilityResult>('/auth/register/check-email', { params: { email } })
  },
  checkUsername(username: string): Promise<AvailabilityResult> {
    return http.get<AvailabilityResult>('/auth/register/check-username', { params: { username } })
  },
  usernameSuggestions(base: string): Promise<string[]> {
    return http.get<string[]>('/auth/register/suggestions', { params: { base } })
  },
  register(payload: RegisterPayload): Promise<UserProfile> {
    return http.post<UserProfile>('/auth/register', payload)
  },
  login(payload: LoginPayload): Promise<LoginResult> {
    return http.post<LoginResult>('/auth/login', payload)
  },
  loginOptions(account: string): Promise<LoginOptions> {
    return http.post<LoginOptions>('/auth/login/options', { account })
  },
  loginTwoFactor(payload: LoginTwoFactorPayload): Promise<LoginResult> {
    return http.post<LoginResult>('/auth/login/2fa', payload)
  },
  sendLoginCode(account: string, turnstileToken?: string): Promise<SendCodeResult> {
    return http.post<SendCodeResult>('/auth/login/code', { account, turnstileToken })
  },
  loginEmailCode(payload: LoginEmailCodePayload): Promise<LoginResult> {
    return http.post<LoginResult>('/auth/login/email-code', payload)
  },
  sendPasswordResetCode(account: string, turnstileToken?: string): Promise<SendCodeResult> {
    return http.post<SendCodeResult>('/auth/password/forgot/code', { account, turnstileToken })
  },
  resetPassword(payload: PasswordResetPayload): Promise<void> {
    return http.post<void>('/auth/password/reset', payload)
  },
  verifyRegisterCode(email: string, code: string): Promise<void> {
    return http.post<void>('/auth/register/verify-code', { email, code })
  },
  refresh(refreshToken: string): Promise<LoginResult> {
    return http.post<LoginResult>('/auth/refresh', { refreshToken })
  },
  logout(access?: string): Promise<void> {
    return http.post<void>('/auth/logout', undefined, access ? { headers: { Authorization: 'Bearer ' + access } } : undefined)
  },
  me(): Promise<UserProfile> {
    return http.get<UserProfile>('/auth/me')
  },
}
