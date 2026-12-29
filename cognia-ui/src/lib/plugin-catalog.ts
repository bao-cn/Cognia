// Safe to import in the web client. Only the isolated desktop process makes connections.
export type PluginTransport = 'http' | 'stdio' | 'local'
export type AuthMethod = 'none' | 'bearer' | 'oauth' | 'dingtalk'

export const dingTalkOrigin = 'https://mcp-gw.dingtalk.com'

// Both single-service and combined gateways include a personal key in the URL.
export function dingTalkAddress(input?: string) {
  const value = input?.trim()
  if (!value || value.length > 4096 || !/^https:\/\/mcp-gw\.dingtalk\.com\/m?server\/[\w-]+\?key=[\w.~+%/=-]+$/.test(value))
    throw new Error('请粘贴钉钉 MCP 市场提供的完整 Streamable HTTP 地址，需包含 key 参数')
  return value
}
export interface Preset {
  id: string
  name: string
  category: string
  description: string
  url?: string
  auth: AuthMethod
  hint?: string
}
export const presets: Preset[] = [
  { id:'drawio', name:'draw.io', category:'图表', description:'绘制架构图、流程图和关系图，支持本机导出 PNG 或生成可编辑链接。', url:'https://mcp.draw.io/mcp', auth:'none' },
  { id:'github', name:'GitHub', category:'开发', description:'检索仓库代码、跟踪 Issue，查看和管理拉取请求。', url:'https://api.githubcopilot.com/mcp/', auth:'oauth' },
  { id:'notion', name:'Notion', category:'协作', description:'搜索工作区、阅读页面，整理项目记录和数据库内容。', url:'https://mcp.notion.com/mcp', auth:'oauth' },
  { id:'feishu', name:'飞书', category:'协作', description:'搜索和编辑飞书云文档，查询群聊、消息和成员信息。', url:'https://mcp.feishu.cn/mcp', auth:'oauth' },
  { id:'dingtalk', name:'钉钉', category:'协作', description:'连接钉钉文档、表格、日历或待办，可分别添加多个服务。', url:dingTalkOrigin, auth:'dingtalk' },
  { id:'linear', name:'Linear', category:'协作', description:'查找项目与任务，整理迭代计划并跟进进度。', url:'https://mcp.linear.app/mcp', auth:'oauth' },
  { id:'jira', name:'Jira', category:'协作', description:'通过 Atlassian 查询工单、管理待办和更新任务状态。', url:'https://mcp.atlassian.com/v2/mcp', auth:'oauth' },
  { id:'drive', name:'Google Drive', category:'云盘', description:'查找云端硬盘中的文件，读取资料并整理文件夹。', url:'https://drivemcp.googleapis.com/mcp/v1', auth:'oauth' },
  { id:'onedrive', name:'OneDrive', category:'云盘', description:'通过 Microsoft Work IQ 查找和管理工作账号中的文件。', url:'https://agent365.svc.cloud.microsoft/agents/tenants/{tenantId}/servers/mcp_OneDriveRemoteServer', auth:'oauth' },
  { id:'plantuml', name:'PlantUML', category:'图表', description:'在本机生成 UML 源码与预览链接，适用于时序图、类图和组件图。', auth:'none' },
  { id:'mermaid', name:'Mermaid', category:'图表', description:'在本机生成流程图、ER 图、甘特图和时序图，支持导出 PNG。', auth:'none' },
]

export interface Plugin {
  icon?: string
  id: string
  name: string
  transport: PluginTransport
  auth: AuthMethod
  url?: string
  command?: string
  args?: string[]
  enabled: boolean
  tools: string[]
  sessionOnly?: boolean
}
export interface PluginInput {
  icon?: string
  id?: string
  name: string
  transport: PluginTransport
  auth: AuthMethod
  url?: string
  command?: string
  args?: string[]
  token?: string
  env?: Record<string, string>
}
export type PluginAction = { type: 'list' } | { type: 'cancel' } | { type: 'save', input: PluginInput }
  | { type: 'remove' | 'disable' | 'enable' | 'test', id: string }
export interface PluginState {
  plugins: Plugin[]
  allowed: boolean
  stdio: boolean
}
