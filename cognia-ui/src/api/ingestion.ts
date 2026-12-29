import type { PageResult } from '@/types/api'
import { http } from './http'

export interface IngestionSettings {
  id: number
  concurrency: number
  queueLimit: number
  maxRetries: number
  retryBackoffSeconds: number
  hnswM: number
  hnswEfConstruction: number
  hnswEfSearch: number
  healthFailureThreshold: number
  queueAlertDepth: number
  failureAlertPercent: number
  alertEmailEnabled: boolean
  alertRecipient?: string
  alertRoleCode?: string
}

export interface IngestionMetrics {
  queueDepth: number
  running: number
  dead: number
  succeeded24h: number
  failed24h: number
  failureRate: number
  avgLatencyMs: number
  p95LatencyMs: number
  embeddingCalls: number
  embeddingFailures: number
  consecutiveFailures: number
  embeddingSuccessRate?: number | null
  embeddingHealthy?: boolean | null
  index: { ready: boolean; message: string }
}

export interface IngestionJob {
  id: string
  documentId: string
  documentName?: string
  channelId?: string
  channelName?: string
  createdAt: string
  availableAt: string
  startedAt?: string
  finishedAt?: string
  elapsedMs?: number
  canRequeue: boolean
  step: string
  status: string
  attempts: number
  maxAttempts: number
  errorMessage?: string
}

export interface IngestionDetail {
  job: IngestionJob
  leaseOwner?: string
  leaseUntil?: string
  documentStatus?: string
  contentType?: string
  fileSize?: number
  version?: number
  processedAt?: string
  chunks: number
  embeddedChunks: number
  embeddingModels?: string
  visuals: number
}

export const ingestionApi = {
  settings: () => http.get<IngestionSettings>('/admin/ingestion/settings'),
  updateSettings: (payload: Partial<IngestionSettings>) =>
    http.put<IngestionSettings>('/admin/ingestion/settings', payload),
  metrics: () => http.get<IngestionMetrics>('/admin/ingestion/metrics'),
  jobs: (params: {page:number, size:number, status:string, step:string, keyword:string}) =>
    http.get<PageResult<IngestionJob>>('/admin/ingestion/jobs', { params }),
  detail: (id:string) => http.get<IngestionDetail>('/admin/ingestion/jobs/' + id),
  requeue: (id: string) => http.post<void>(`/admin/ingestion/jobs/${id}/requeue`),
  rebuildIndex: () => http.post<{ ready: boolean; message: string }>('/admin/ingestion/index/rebuild'),
}
