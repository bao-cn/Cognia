import { app, dialog, shell, type BrowserWindow } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { workspaceState, type WorkspaceAction } from './workspace-state.ts'

export type { WorkspaceAction }

export function directory(account: string, api: string) {
  if (!/^\d{1,20}$/.test(account)) throw new Error('请先登录')
  const server = createHash('sha256').update(api).digest('hex').slice(0, 16)
  return path.join(app.getPath('userData'), 'workspaces', server, account)
}

let selection: { dir: string, folders: Map<string, string> } | undefined

export async function pickFolders(win: BrowserWindow, account: string, api: string, append: boolean) {
  const dir = directory(account, api)
  const choice = await dialog.showOpenDialog(win, {
    title: '选择项目文件夹', properties: ['openDirectory', 'multiSelections', 'createDirectory'],
    buttonLabel: '添加到工作空间',
  })
  if (choice.canceled) return []
  if (!append || selection?.dir !== dir) selection = { dir, folders: new Map() }
  const items = []
  for (const file of choice.filePaths) {
    const folder = await realpath(file)
    const id = randomUUID()
    selection.folders.set(id, folder)
    items.push({ id, path: folder })
  }
  return items
}

export async function workspace(account: string, api: string, action: WorkspaceAction) {
  const dir = directory(account, api)
  const result = await workspaceState(dir, action, selection?.dir === dir ? selection.folders : undefined,
    path.join(app.getPath('home'), '.cognia', 'workspace'))
  if (typeof action === 'object' && ('create' in action || 'configure' in action)) selection = undefined
  if (typeof action === 'object' && 'open' in action && await shell.openPath(result.roots[action.open]!))
    throw new Error('无法打开工作空间目录')
  return result
}
