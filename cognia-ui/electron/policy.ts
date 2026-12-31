import type { NativeName } from './agent.ts'

export type Access = 'ask' | 'read' | 'off'
export interface WorkspaceEntry {
  id: string
  name: string
  roots: string[]
  access: Access
  pinned?: boolean
  archived?: boolean
}
export interface Workspace extends WorkspaceEntry {
  isDefault: boolean
  entries: WorkspaceEntry[]
}

const reads = new Set<NativeName>(['office_read', 'read_file', 'list_directory', 'list_files', 'search_text', 'file_info'])
export function permission(name: NativeName, access: Access) {
  if (name === 'calculate') return 'free'
  if (access === 'off') return 'deny'
  if (reads.has(name)) return 'read'
  if (access !== 'ask') return 'deny'
  if (name === 'run_command') return 'command'
  if (name === 'mcp_list' || name === 'mcp_call') return 'plugin'
  return ['office_create', 'office_convert', 'office_edit', 'write_file', 'edit_file', 'make_directory'].includes(name) ? 'write' : 'deny'
}

// This list can only restrict the built-in tools and local approval policy.
export interface DesktopPolicy {
  account?: string
  plugins?: { id:string, name:string }[]
  agent?: AgentSettings
  allowed: string[]
  folders?: { alias: string, name: string }[]
  runtime?: boolean
  prompts?: Record<string, string>
  descriptions?: Record<string, string>
  plan: string
  answer: string
}

export const approvalModes = ['ask', 'auto', 'full'] as const
export type ApprovalMode = typeof approvalModes[number]
export interface ApprovalRequest {
  id: string
  name: string
  reason: string
  details: string
  paths: string[]
  elevated?: boolean
  external?: boolean
}
export interface AgentSettings {
  maxSteps: number
  maxTools: number
  maxPerTool: number
  resultChars: number
  tokenBudget: number
  maxOutputTokens: number
  maxRetries: number
  showCounts: boolean
  permissionCeiling: ApprovalMode
}

export function restrictMode(requested: ApprovalMode, ceiling: ApprovalMode = 'ask'): ApprovalMode {
  const rank = Math.min(approvalModes.indexOf(requested), approvalModes.indexOf(ceiling))
  return approvalModes[rank] ?? 'ask'
}

// Hard denials (disabled tools, read-only workspaces)
// are checked independently and can never be lifted by this decision.
export function approvalReason(mode: ApprovalMode, name: NativeName, external: boolean, elevated = false) {
  if (name === 'run_command' && elevated)
    return '管理员命令可以修改系统和工作空间外的文件。请核对程序、参数和工作目录，仅在系统授权窗口中验证身份。'
  if (mode === 'full' || name === 'calculate') return ''
  if (name === 'run_command') return '命令以当前系统用户身份运行，可能访问工作空间外的文件或网络。'
  if (external) return '此操作会访问工作空间之外的路径。'
  if (reads.has(name)) return ''
  if (mode === 'auto' && (['office_create', 'office_convert', 'office_edit', 'make_directory'].includes(name))) return ''
  return '此操作将写入本地文件或目录。'
}

export function webApprovalReason(mode: ApprovalMode, localData: boolean, name: string) {
  if (mode === 'full') return ''
  if (localData) return '已使用本机工具，请检查联网参数中是否包含隐私信息。'
  if (mode === 'ask' || name === 'web_fetch') return '此操作会向外部服务发送请求。'
  return ''
}
