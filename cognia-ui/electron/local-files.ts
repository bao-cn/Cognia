import { constants, rmSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, readdir, realpath, rename, writeFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import type { Skill } from '../src/types/api.ts'

async function plainFile(file: string, limit: number) {
  if (await realpath(file) !== file || !(await lstat(file)).isFile()) throw new Error('文件无效')
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0))
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.nlink !== 1 || info.size > limit) throw new Error('文件过大或不是普通文件')
    return await handle.readFile()
  } finally { await handle.close() }
}

// Only read Markdown instructions, never scripts or resources mentioned by them.
export async function localSkills(home: string): Promise<Skill[]> {
  const dir = path.join(await realpath(home), '.cognia', 'skills')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  if (await realpath(dir) !== dir) return []
  const skills: Skill[] = []
  for (const item of await readdir(dir, { withFileTypes: true })) {
    if (skills.length >= 200) break
    if (item.name.startsWith('.') || !(item.isDirectory() || (item.isFile() && /\.md$/i.test(item.name)))) continue
    const file = item.isDirectory() ? path.join(dir, item.name, 'SKILL.md') : path.join(dir, item.name)
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await plainFile(file, 64 * 1024)).replace(/\r\n/g, '\n')
      const header = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/)
      const field = (key: string) => header?.[1]?.split('\n').find(line => line.startsWith(key + ':'))
        ?.slice(key.length + 1).trim().replace(/^(['"])(.*)\1$/, '$2')
      const name = field('name') || path.basename(item.name, '.md')
      const instructions = text.slice(header?.[0].length ?? 0).trim()
      if (!instructions || instructions.length > 12000 || name.length > 80 || /[\x00-\x1f]/.test(name)) continue
      skills.push({
        id: 'local-' + createHash('sha256').update(item.name).digest('hex'), local: true,
        name, instructions, description: field('description')?.slice(0, 300) || '',
        ownerSlug: '本机', ownerType: 'USER', ownerId: '', member: true, subscribed: false,
        canEdit: false, enabled: true, isPublic: false,
      })
    } catch { /* Missing, linked or unreadable entries are not skills. */ }
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name))
}

export interface Download {
  id: string
  name: string
  temporary: boolean
  size?: number
  canOpen?: boolean
  missing?: boolean
}
const roots = new Set<string>()
const downloads = new Map<string, { file: string, account: string, workspace?: string }>()

// A saved chat owns a stable subdirectory. IDs from the renderer never become path components.
export function conversationPath(base: string, accountDir: string, conversation: string) {
  if (typeof conversation !== 'string' || !conversation.trim() || conversation.length > 128)
    throw new Error('对话标识无效')
  const key = createHash('sha256').update(JSON.stringify([path.basename(path.dirname(accountDir)),
    path.basename(accountDir), conversation])).digest('hex')
  return path.join(base, key)
}

async function ensurePrivateFolder(folder: string) {
  try { await mkdir(folder, { mode: 0o700 }) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
  if (await realpath(folder) !== folder || !(await lstat(folder)).isDirectory())
    throw new Error('对话工作目录已改变或包含链接')
}

export async function conversationFolder(base: string, accountDir: string, conversation: string) {
  const folder = conversationPath(base, accountDir, conversation)
  if (await realpath(base) !== base) throw new Error('默认工作目录已改变')
  await ensurePrivateFolder(folder)
  await ensurePrivateFolder(path.join(folder, 'scratch'))
  return folder
}

const temporarySessions = new Map<string, string>()
export async function temporaryFolder(temp: string, session?: string) {
  const previous = session && temporarySessions.get(session)
  if (previous) {
    await ensurePrivateFolder(previous)
    await ensurePrivateFolder(path.join(previous, 'scratch'))
    return previous
  }
  const root = await mkdtemp(path.join(await realpath(temp), 'cognia-research-'))
  roots.add(root)
  await ensurePrivateFolder(path.join(root, 'scratch'))
  if (session) temporarySessions.set(session, root)
  return root
}

export function isScratch(root: string, file: string) {
  return path.relative(root, file).split(path.sep)[0]?.toLowerCase() === 'scratch'
}

export function registerDownload(root: string, file: string, account: string): Download | undefined {
  const relative = path.relative(root, file)
  if (!roots.has(root) || !relative || relative.startsWith('..') || path.isAbsolute(relative)
    || isScratch(root, file)) return
  const id = randomUUID()
  downloads.set(id, { file, account })
  return { id, name: path.basename(file), temporary: true }
}

export function canOpenDocument(file: string) {
  return /\.(docx?|xlsx?|pptx?|odt|ods|odp|rtf|pdf|csv|tsv|txt|md|png|jpe?g|webp|gif|bmp|mp3|wav|mp4|mov)$/i.test(file)
}

async function checkDocument(file: string) {
  if (await realpath(file) !== file) throw new Error('文件路径已改变')
  const info = await lstat(file)
  if (!info.isFile() || info.nlink !== 1) throw new Error('文件无效')
  return { size: info.size, canOpen: canOpenDocument(file) && (process.platform === 'win32' || !(info.mode & 0o111)) }
}

export async function registerOutput(file: string, account: string, ids: Map<string, string>, temporaryRoot?: string) {
  const name = path.basename(file)
  if (!name || /^[.~]/.test(name) || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name)) return
  const meta = await checkDocument(file)
  let id = ids.get(file)
  if (!id) {
    if (temporaryRoot) id = registerDownload(temporaryRoot, file, account)?.id
    else {
      id = randomUUID()
      downloads.set(id, { file, account })
    }
    if (!id) return
    ids.set(file, id)
  }
  return { id, name, ...meta, temporary: !!temporaryRoot }
}

// The renderer can only refer to opaque IDs issued after a successful local tool.
export async function registeredFile(id: string, account: string) {
  const item = downloads.get(id)
  if (!item || item.account !== account) throw new Error('文件已失效')
  try {
    return { file: item.file, ...await checkDocument(item.file) }
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? ''))
      throw new Error('文件不存在，可能已被移动或删除')
    throw error
  }
}

export async function downloadData(id: string, account: string) {
  const { file } = await registeredFile(id, account)
  return { name: path.basename(file), data: await plainFile(file, 64 * 1024 * 1024) }
}

export function cleanupResearch() {
  downloads.clear()
  for (const root of roots) {
    try { rmSync(root, { recursive: true, force: true }) } catch { /* OS temp cleanup will retry */ }
  }
  roots.clear()
  temporarySessions.clear()
}

export interface OutputTurn { conversation: string, started: number }
interface SavedFile extends Download { file: string, workspace: string }

function indexPath(dir: string, turn: OutputTurn) {
  if (!turn.conversation || !Number.isSafeInteger(turn.started) || turn.started < 1) throw new Error('对话记录无效')
  const key = createHash('sha256').update(JSON.stringify([turn.conversation, turn.started])).digest('hex')
  return path.join(dir, 'outputs', key + '.json')
}

function inside(file: string, roots: string[]) {
  return roots.some(root => {
    const rel = path.relative(root, file)
    return rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
  })
}

// Device-local metadata only. A turn's file paths always come from successful
// native operations, never from the server transcript or renderer.
export async function persistOutputs(dir: string, turn: OutputTurn, space: { id: string, roots: string[] },
  account: string, ids: Map<string, string>) {
  const saved: SavedFile[] = []
  for (const [file, id] of ids) {
    const item = downloads.get(id)
    if (!item || item.account !== account || item.file !== file || !inside(file, space.roots)) continue
    item.workspace = space.id
    const meta = await checkDocument(file).catch(() => ({}))
    saved.push({ id, file, workspace: space.id, name: path.basename(file), temporary: false, ...meta })
  }
  if (!saved.length) return
  const dest = indexPath(dir, turn)
  await mkdir(path.dirname(dest), { recursive: true, mode: 0o700 })
  const temp = dest + '.' + randomUUID()
  await writeFile(temp, JSON.stringify(saved), { flag: 'wx', mode: 0o600 })
  await rename(temp, dest)
}

export function revokeRemovedOutputs(account: string, entries: { id: string, roots: string[] }[]) {
  for (const [id, item] of downloads) {
    if (item.account !== account || !item.workspace) continue
    const space = entries.find(entry => entry.id === item.workspace)
    if (!space || !inside(item.file, space.roots)) downloads.delete(id)
  }
}

export async function restoreOutputs(dir: string, turn: OutputTurn, entries: {id: string, roots: string[]}[], account: string) {
  let rows: SavedFile[]
  try {
    rows = JSON.parse((await plainFile(indexPath(dir, turn), 4 * 1024 * 1024)).toString('utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw new Error('无法读取本机文件记录')
  }
  const result: Download[] = []
  for (const row of rows) {
    const space = entries.find(s => s.id === row.workspace)
    if (!space || !path.isAbsolute(row.file)) continue
    const allowed = space.id === 'default' ? [conversationPath(space.roots[0]!, dir, turn.conversation)] : space.roots
    if (!inside(row.file, allowed)) continue
    const { file, id } = row
    const meta = await checkDocument(file).catch(() => undefined)
    downloads.set(id, { account, file, workspace: row.workspace })
    result.push({ id, name: path.basename(file), temporary: false, size: row.size, canOpen: row.canOpen,
      ...meta, missing: !meta })
  }
  return result
}
