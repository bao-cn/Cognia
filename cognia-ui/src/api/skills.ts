import type { AdminSkill, PageResult, Skill, SkillDraft } from '@/types/api'
import { http } from './http'

export const skillApi = {
  list(params?: { ownerType?: string, ownerId?: string, discover?: boolean }) {
    return http.get<Skill[]>('/skills', { params })
  },
  save(draft: SkillDraft, id?: string) {
    return id ? http.put<Skill>(`/skills/${id}`, draft) : http.post<Skill>('/skills', draft)
  },
  remove(id: string) {
    return http.delete(`/skills/${id}`)
  },
  subscribe(id: string, enabled: boolean) {
    return http.put<void>(`/skills/${id}/subscription`, null, { params: { enabled } })
  },
}

export const adminSkillApi = {
  list(params: { page: number, size: number, keyword: string, isPublic?: boolean, enabled?: boolean }) {
    return http.get<PageResult<AdminSkill>>('/admin/skills', { params })
  },
  setEnabled(id: string, enabled: boolean) {
    return http.put<void>(`/admin/skills/${id}/enabled`, null, { params: { enabled } })
  },
}
