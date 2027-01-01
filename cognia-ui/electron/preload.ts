import type { PluginAction } from '../src/lib/plugin-catalog'
import type { OutputTurn, Download } from './local-files'
import { contextBridge, ipcRenderer } from 'electron'
import { imageInstructions, react, type AgentHooks, type AgentNotice, type Definition } from './agent'
import type { ApprovalMode, ApprovalRequest } from './policy'
import type { WorkspaceAction } from './workspace'
import type { LinkInfo, MobileRequest, MobileResponse } from './mobile-link'

let accessToken: string | null = null

const active = new Map<string, AgentHooks>()
ipcRenderer.on('agent:approval', async (_event, taskId: string, request: ApprovalRequest) => {
  const hooks = active.get(taskId)
  if (!hooks) return
  let approved = false
  try {
    approved = !hooks.cancelled() && await hooks.approve?.(request) === true
  } finally {
    await ipcRenderer.invoke('agent:decision', taskId, request.id, approved && !hooks.cancelled())
  }
})

async function runAgent(account: string, tools: Definition[], hooks: AgentHooks & { started(id: string): void },
  workspaceId: string, getMode: () => ApprovalMode, history?: OutputTurn, temporaryKey?: string) {
  const { id, access, policy } = await ipcRenderer.invoke('agent:begin', account, accessToken, workspaceId, history, temporaryKey)
  active.set(id, hooks)
  try {
    if (hooks.cancelled()) throw new Error('已停止')
    hooks.started(id)
    const files = new Map<string,Download>()
    const context = await react(tools, {
      ...hooks,
      async remote(name, args) {
        if (name === 'web_search' || name === 'web_fetch') {
          if (!await ipcRenderer.invoke('agent:web', id, name, JSON.stringify(args, null, 2), accessToken, getMode())) return '用户拒绝了本次操作'
        }
        if (hooks.cancelled()) throw new Error('已停止')
        return hooks.remote(name, args)
      },
    }, async (name, args) => {
      // Snapshot only this invocation. A pending approval keeps its original nonce.
      const response = await ipcRenderer.invoke('agent:tool', id, name, args, accessToken, getMode())
      if (typeof response === 'string') return response
      if (response.historyError) hooks.historyError?.()
      for (const file of response.downloads ?? []) {
        files.set(file.id,file)
        hooks.download?.(file)
      }
      return response.result
    }, access, policy)
    return context + imageInstructions([...files.values()],policy)
  } finally {
    active.delete(id)
    await ipcRenderer.invoke('agent:end', id)
  }
}

if (process.isMainFrame) {
  const updateTheme = () => {
    const root = document.documentElement
    return ipcRenderer.invoke('window:theme', root.classList.contains('dark'), root.hasAttribute('data-platform-preview'), root.dataset.themeSource)
  }
  window.addEventListener('DOMContentLoaded', () => {
    void updateTheme()
    new MutationObserver(updateTheme).observe(document.documentElement, {
      attributeFilter: ['class', 'data-platform-preview', 'data-theme-source'],
    })
  })
  contextBridge.exposeInMainWorld('electronAPI', {
    isElectron: true,
    mobile: {
      resume: (account: string) => ipcRenderer.invoke('mobile:resume', account, accessToken),
      addresses: () => ipcRenderer.invoke('mobile:addresses'),
      open: (account: string) => ipcRenderer.invoke('mobile:open', account, accessToken),
      push: (id: string, data: string) => ipcRenderer.send('mobile:event', id, data),
      file: (account: string, id: string) => ipcRenderer.invoke('mobile:file', account, id),
      close: () => ipcRenderer.invoke('mobile:close'),
      approve: (id: string) => ipcRenderer.invoke('mobile:approve', id),
      listen(status: (state?: LinkInfo) => void, request: (id: string, msg: MobileRequest) => Promise<MobileResponse>) {
        const update = (_: Electron.IpcRendererEvent, state?: LinkInfo) => status(state)
        const handle = async (_: Electron.IpcRendererEvent, key: string, id: string, msg: MobileRequest) => {
          let answer: MobileResponse
          try { answer = await request(id, msg) }
          catch { answer = { error: '电脑未能处理请求，请查看桌面端' } }
          await ipcRenderer.invoke('mobile:reply', key, answer)
        }
        ipcRenderer.on('mobile:status', update)
        ipcRenderer.on('mobile:request', handle)
        return () => {
          ipcRenderer.off('mobile:status', update)
          ipcRenderer.off('mobile:request', handle)
        }
      },
    },
    session: {
      enroll: (access: string, refresh: string) => ipcRenderer.invoke('session:enroll', access, refresh),
      restore: () => ipcRenderer.invoke('session:restore'),
      forget: () => ipcRenderer.invoke('session:forget'),
      updateAccess: (token: string | null) => { accessToken = token },
    },
    platform: process.platform,
    windowControl: (action: string) => ipcRenderer.invoke('window:control', action),
    arch: process.arch,
    electronVersion: process.versions.electron,
    runAgent,
    notifyAgent: (notice: AgentNotice) => ipcRenderer.invoke('agent:notify', notice),
    onOpenTask: (open: (notice: AgentNotice) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, notice: AgentNotice) => open(notice)
      ipcRenderer.on('agent:open-task', handler)
      return () => { ipcRenderer.off('agent:open-task', handler) }
    },
    plugins: (account: string, action: PluginAction) => ipcRenderer.invoke('agent:plugins', account, action, accessToken),
    localSkills: () => ipcRenderer.invoke('agent:skills'),
    outputs: (account: string, conversation: string, times: number[]) =>
      ipcRenderer.invoke('agent:outputs', account, conversation, times),
    previewImage: (id: string, account: string) => ipcRenderer.invoke('agent:image', id, account),
    fileIcon: (id: string, account: string) => ipcRenderer.invoke('agent:file-icon', id, account),
    fileApps: (id: string, account: string, refresh?: boolean) => ipcRenderer.invoke('agent:file-apps', id, account, refresh),
    fileAction: (id: string, account: string, action: string, application?: string) =>
      ipcRenderer.invoke('agent:file-action', id, account, action, application),
    saveDownload: (id: string, account: string) => ipcRenderer.invoke('agent:save', id, account),
    pickFolders: (account: string, append: boolean) => ipcRenderer.invoke('agent:pick-folders', account, append),
    workspace: (account: string, action: WorkspaceAction) => ipcRenderer.invoke('agent:workspace', account, action),
    stopAgent: (id: string) => ipcRenderer.invoke('agent:end', id),
  })
}
