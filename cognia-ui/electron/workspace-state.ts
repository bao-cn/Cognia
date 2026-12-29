import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Access, Workspace, WorkspaceEntry } from './policy.ts'

export type WorkspaceAction = 'get' | 'reset' | Access
  | { create: string, folders: string[] } | { select: string } | { open: number }
  | { pin: string, pinned: boolean } | { archive: string, archived: boolean }
  | { configure: string, name: string, folders: string[], access: Access }
  | { rename: string, name: string } | { remove: string }
const validAccess = (value: unknown): value is Access => value === 'ask' || value === 'read' || value === 'off'

function checkedName(value: string, entries: WorkspaceEntry[], except?: string) {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > 60 || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name))
    throw new Error('项目名称需为 1 至 60 个可见字符')
  if (entries.some(entry => entry.id !== except && entry.name.toLowerCase() === name.toLowerCase()))
    throw new Error('项目名称已存在')
  return name
}

/** Folder IDs are issued by the main process for the latest native selection. */
export async function workspaceState(dir: string, action: WorkspaceAction,
  picked = new Map<string, string>(), fallback = path.join(dir, 'files')): Promise<Workspace> {
  const file = path.join(dir, 'settings.json')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await mkdir(fallback, { recursive: true, mode: 0o700 })
  const original: WorkspaceEntry = {
    id: 'default', name: '默认工作空间', roots: [await realpath(fallback)], access: 'ask',
  }
  const entries = [original]
  let current = original
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'))
    if (Array.isArray(saved.entries)) {
      for (const entry of saved.entries) {
        if (!validAccess(entry.access)) throw new Error()
        if (entry.id === original.id) original.access = entry.access
        else {
          const roots = entry.roots ?? [entry.root]
          if (!Array.isArray(roots) || !roots.length || !roots.every(root => typeof root === 'string' && path.isAbsolute(root))
              || typeof entry.name !== 'string' || typeof entry.id !== 'string') throw new Error()
          entries.push({ id: entry.id, name: entry.name, roots, access: entry.access,
            pinned: entry.pinned === true, archived: entry.archived === true })
        }
      }
      current = entries.find(entry => entry.id === saved.selected) ?? original
    } else {
      if (validAccess(saved.access)) original.access = saved.access
      if (typeof saved.path === 'string' && path.isAbsolute(saved.path) && saved.path !== original.roots[0]) {
        current = { id: 'legacy', name: path.basename(saved.path) || saved.path, roots: [saved.path], access: original.access }
        entries.push(current)
      }
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('无法读取工作空间设置')
  }

  function ordered() {
    return [original, ...entries.slice(1).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))]
  }
  function find(id: string) {
    const entry = entries.find(item => item.id === id)
    if (!entry) throw new Error('工作空间不存在')
    return entry
  }
  if (action && typeof action === 'object') {
    if ('pin' in action || 'archive' in action) {
      const item = find('pin' in action ? action.pin : action.archive)
      if (item === original) throw new Error('默认工作空间始终置顶且不能归档')
      if ('pin' in action) item.pinned = action.pinned === true
      else item.archived = action.archived === true
    } else if ('create' in action || 'configure' in action) {
      const item = 'configure' in action ? find(action.configure) : undefined
      if (item === original) throw new Error('默认工作空间目录不可修改')
      const name = checkedName('create' in action ? action.create : action.name, entries, item?.id)
      if (!Array.isArray(action.folders) || !action.folders.length) throw new Error('请至少选择一个文件夹')
      const roots: string[] = []
      for (const key of new Set(action.folders)) {
        // Existing grants are scoped to this entry. A new path must come from the native picker.
        const folder = item?.roots.includes(key) ? key : picked.get(key)
        if (!folder || !(await stat(folder)).isDirectory() || await realpath(folder) !== folder)
          throw new Error('请选择有效的本机文件夹')
        if (!roots.includes(folder)) roots.push(folder)
      }
      // Creating a folder must not change the active conversation's file scope.
      if (item && 'configure' in action) {
        if (!validAccess(action.access)) throw new Error('权限设置无效')
        Object.assign(item, { name, roots, access: action.access })
      } else entries.push({ id: randomUUID(), name, roots, access: current.access })
    } else if ('select' in action) current = find(action.select)
    else if ('open' in action) {
      const folder = current.roots[action.open]
      if (!Number.isSafeInteger(action.open) || !folder || !(await stat(folder)).isDirectory() || await realpath(folder) !== folder)
        throw new Error('工作空间目录不可用')
      return { ...current, isDefault: current === original, entries: ordered() }
    } else if ('rename' in action) {
      const item = find(action.rename)
      if (item === original) throw new Error('默认工作空间不可重命名')
      item.name = checkedName(action.name, entries, item.id)
    } else if ('remove' in action) {
      const item = find(action.remove)
      if (item === original) throw new Error('默认工作空间不可删除')
      entries.splice(entries.indexOf(item), 1)
      if (item === current) current = original
    } else throw new Error('无效的工作空间操作')
  } else if (action === 'reset') current = original
  else if (validAccess(action)) current.access = action
  else if (action !== 'get') throw new Error('无效的工作空间操作')

  if (action !== 'get') {
    const temp = file + '.' + randomUUID()
    await writeFile(temp, JSON.stringify({ selected: current.id, entries }), { mode: 0o600, flag: 'wx' })
    await rename(temp, file)
  }
  return { ...current, isDefault: current === original, entries: ordered() }
}
