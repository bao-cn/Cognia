import type { ChatContextInfo, ChatUsageInfo, PlanningUsage, ChatCapabilities, ChatConversation, ChatConversationDetail, CitationSource, PublicChatModel } from '@/types/api'
export type { CitationSource, ChatContextInfo, ChatUsageInfo }
import { http, streamFetch } from './http'

import { API_BASE as BASE_URL } from '@/lib/api-base'

export interface WorkspacePreview {
  id: string
  title: string
  workspaceId: string
  more: boolean
  pinned: boolean
  favorited: boolean
}

export interface ChatMessagePayload {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatAttachmentPayload {
  type: 'IMAGE' | 'TEXT'
  name: string
  mimeType?: string
  dataUrl?: string
  text?: string
  url?: string
  key?: string
}

export interface ChatAttachmentResult extends ChatAttachmentPayload {
  kind: 'IMAGE' | 'TEXT'
  size: number
  url?: string
  key?: string
}

export interface ChatStreamPayload {
  modelId?: number
  messages: ChatMessagePayload[]
  channelIds?: string[]
  skillId?: string
  skillRefs?: (import('@/lib/inline-skills').SkillRef & { localInstructions?: string })[]
  supplementalContext?: string
  outputLimit?: number
  jsonOutput?: boolean
  allowContextSummary?: boolean
  planning?: PlanningUsage
  execution?: import('@/lib/agent-history').TurnHistory
  effort?: string
  thinking?: boolean
  conversationId?: string
  workspaceId?: string
  temporary?: boolean
  webSearch?: boolean
  attachments?: ChatAttachmentPayload[]
  regenerate?: boolean
  editMessageIndex?: number
  debug?: boolean
  debugTopK?: number
  debugRerankEnabled?: boolean
  debugToolsEnabled?: boolean
}

export interface ChatCacheInfo {
  hitType: 'SEMANTIC' | 'RETRIEVAL' | 'NONE'
  similarity?: number
  cacheKey?: string
  hits?: number
  requests?: number
  hitRate?: number
}

export interface ChatStreamHandlers {
  onStart?: (data: { model: string, provider: string, supportsTools: boolean, supportsVision?: boolean, conversationId?: string }) => void
  onCache?: (data: ChatCacheInfo) => void
  onContext?: (data: ChatContextInfo) => void
  onUsage?: (data: ChatUsageInfo) => void
  onCitations?: (sources: CitationSource[]) => void
  onReasoning?: (delta: string) => void
  onText?: (delta: string) => void
  onTool?: (data: { id?: string, name: string, status: string, title?: string, plan?: string, arguments?: string, output?: string, failed?: boolean }) => void
  onDone?: (data: { assistantMessageId?: string, memoryTicket?: string }) => void
  onTruncated?: (message: string) => void
  onTrace?: (traceId: string) => void
  onError?: (message: string) => void
}

export const chatApi = {
  models(): Promise<PublicChatModel[]> {
    return http.get<PublicChatModel[]>('/chat/models')
  },

  uploadAttachment(file: File, conversationId?: string | null, temporary = false): Promise<ChatAttachmentResult> {
    // Temporary images go straight to the model, without creating a stored draft.
    if (temporary && file.type.startsWith('image/')) {
      if (!file.size || file.size > 10 * 1024 * 1024) return Promise.reject(new Error('图片不能为空或超过 10 MB'))
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(new Error('无法读取图片'))
        reader.onload = () => resolve({ type: 'IMAGE', kind: 'IMAGE', name: file.name, size: file.size,
          mimeType: file.type, dataUrl: String(reader.result) })
        reader.readAsDataURL(file)
      })
    }
    const form = new FormData()
    form.append('file', file)
    if (conversationId) form.append('conversationId', conversationId)
    return http.post<ChatAttachmentResult>('/chat/attachments', form, {
      timeout: 180000,
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  },

  capabilities(): Promise<ChatCapabilities> {
    return http.get<ChatCapabilities>('/chat/capabilities')
  },

  workspacePreviews() {
    return http.get<WorkspacePreview[]>('/chat/workspaces/preview')
  },

  submitTurn(payload: ChatStreamPayload, signal: AbortSignal) {
    return http.post<{ conversationId: string, userMessageId: string, memoryTools?: import('../../electron/agent').Definition[] }>('/chat/turns', payload, { signal })
  },

  interrupt(id: string, execution: import('@/lib/agent-history').TurnHistory, planning: PlanningUsage, content: string) {
    return http.post<string>(`/chat/conversations/${encodeURIComponent(id)}/interrupt`,
      { execution, planning, content: content.slice(-128000) }, { timeout: 10000 })
  },

  conversations(archived = false, offset = 0, workspaceId?: string): Promise<ChatConversation[]> {
    return http.get<ChatConversation[]>('/chat/conversations', { params: { archived, offset, workspaceId } })
  },

  conversation(id: string | number): Promise<ChatConversationDetail> {
    return http.get<ChatConversationDetail>(`/chat/conversations/${id}`)
  },

  renameConversation(id: string, title: string) {
    return http.put<void>(`/chat/conversations/${id}/title`, { title })
  },

  moveConversation(id: string, workspaceId: string) {
    return http.put<void>(`/chat/conversations/${id}/workspace`, { workspaceId })
  },

  resetWorkspace(id: string) {
    return http.put<void>(`/chat/workspaces/${id}/reset`)
  },

  pinConversation(id: string | number, pinned: boolean): Promise<void> {
    return http.put<void>(`/chat/conversations/${id}/pin`, { pinned })
  },

  archiveConversation(id: string | number, archived = true): Promise<void> {
    return http.put<void>(`/chat/conversations/${id}/archive`, { archived })
  },

  forkConversation(id: string | number, messageIndex: number): Promise<ChatConversationDetail> {
    return http.post<ChatConversationDetail>(`/chat/conversations/${id}/fork`, { messageIndex })
  },

  submitFeedback(messageId: string | number, type: 'LIKE' | 'DISLIKE', reason?: string): Promise<void> {
    return http.post<void>(`/chat/messages/${messageId}/feedback`, { type, reason })
  },

  async stream(payload: ChatStreamPayload, handlers: ChatStreamHandlers, signal?: AbortSignal): Promise<void> {
    const response = await streamFetch(`${BASE_URL}/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(payload),
      signal,
    })
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      throw new Error(text || `请求失败（${response.status}）`)
    }
    if (!response.body) throw new Error('当前浏览器不支持流式响应')

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let boundary = buffer.indexOf('\n\n')
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        boundary = buffer.indexOf('\n\n')
        const data = frame.split('\n')
          .filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trim())
          .join('\n')
        if (!data) continue
        let event: any
        try {
          event = JSON.parse(data)
        } catch {
          continue
        }
        switch (event.type) {
          case 'start': handlers.onStart?.(event); break
          case 'cache': handlers.onCache?.(event); break
          case 'context': handlers.onContext?.(event); break
          case 'usage': handlers.onUsage?.(event); break
          case 'citations': handlers.onCitations?.(event.sources ?? []); break
          case 'reasoning': handlers.onReasoning?.(event.delta ?? ''); break
          case 'text': handlers.onText?.(event.delta ?? ''); break
          case 'tool': handlers.onTool?.(event); break
          case 'done': handlers.onDone?.(event); break
          case 'truncated': handlers.onTruncated?.(event.message ?? '生成已停止，请重新尝试'); break
          case 'trace': if (event.traceId) handlers.onTrace?.(String(event.traceId)); break
          case 'error': handlers.onError?.(event.message ?? '模型请求失败'); break
        }
      }
    }
  },
}
