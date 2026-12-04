import { http } from './http'
import type { Bot, BotChannelOption, BotPlatform, BotUserBinding, SaveBotPayload } from '@/types/api'

export const botApi = {
  list() {
    return http.get<Bot[]>('/bots')
  },
  get(id: string) {
    return http.get<Bot>(`/bots/${id}`)
  },
  channels() {
    return http.get<BotChannelOption[]>('/bots/channels')
  },
  callbackBase() {
    return http.get<{ baseUrl: string; environment: string }>('/bots/callback-base')
  },
  create(payload: SaveBotPayload) {
    return http.post<Bot>('/bots', payload)
  },
  update(id: string, payload: SaveBotPayload) {
    return http.put<Bot>(`/bots/${id}`, payload)
  },
  setEnabled(id: string, enabled: boolean) {
    return http.patch<Bot>(`/bots/${id}/enabled`, { enabled })
  },
  remove(id: string) {
    return http.delete<void>(`/bots/${id}`)
  },
  bindings(id: string) {
    return http.get<BotUserBinding[]>(`/bots/${id}/bindings`)
  },
  addBinding(id: string, platformUserId: string, username: string) {
    return http.post<BotUserBinding>(`/bots/${id}/bindings`, { platformUserId, username })
  },
  removeBinding(id: string, bindingId: number) {
    return http.delete<void>(`/bots/${id}/bindings/${bindingId}`)
  },
}

export type { Bot, BotChannelOption, BotPlatform, BotUserBinding, SaveBotPayload }
