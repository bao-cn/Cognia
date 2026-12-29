import { http } from './http'
import type { AdminDashboard, ChannelInsights, DashboardTrend, DashboardTokenStat, PageResult } from '@/types/api'

export type DashboardView = 'tokens' | 'models' | 'requests' | 'jobs' | 'embedding' | 'tasks'
export interface Usage extends DashboardTokenStat {
  requests: number; calls: number; errors: number; avgDurationMs: number
}
export interface RequestLog {
  id: string; time: string; modelName: string; status: string; errorType?: string; errorCode?: string
  traceId?: string; durationMs: number; retrievalMs: number; rerankMs: number; rounds: number
  inputTokens: number; outputTokens: number; retrievalUsed: boolean; retrievalHit: boolean
}
export interface OperationLog {
  id: string; time: string; subject: string; status: string; detail: string; durationMs?: number
}
export interface RequestStage { name: string; status: string; startMs: number; durationMs: number }
interface Paging { keyword?: string; page: number; size: number }

const base = '/admin/dashboard'
export const dashboardApi = {
  overview: () => http.get<AdminDashboard>(base),
  trends: (start: string, end: string) => http.get<DashboardTrend[]>(base + '/trends', { params: { start, end } }),
  usage: (params: Paging & { group: 'USER' | 'MODEL'; order: string }) =>
    http.get<PageResult<Usage>>(base + '/usage', { params }),
  requests: (params: Paging & { filter: string; model?: string; error?: string }) =>
    http.get<PageResult<RequestLog>>(base + '/requests', { params }),
  stages: (id: string) => http.get<RequestStage[]>(base + '/stages/' + encodeURIComponent(id)),
  events: (view: 'jobs' | 'embedding' | 'tasks', params: Paging & { status?: string }) =>
    http.get<PageResult<OperationLog>>(base + (view === 'tasks' ? '/tasks' : '/ingestion'),
      { params: { ...params, embedding: view === 'embedding' || undefined } }),
  channelInsights: (channelId: number) => http.get<ChannelInsights>(`/channels/${channelId}/insights`),
}
