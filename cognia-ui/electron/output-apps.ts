import { app, shell } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { open, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
export interface FileApp { id: string, name: string, preferred: boolean, icon?: string }

const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
const dataDirs = [process.env.XDG_DATA_HOME || path.join(homedir(), '.local/share'),
  ...(process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':')].filter(dir => path.isAbsolute(dir))
const options = { timeout: 3000, windowsHide: true, maxBuffer: 128 * 1024 }
const gioOptions = { ...options, env: { ...process.env, LC_ALL: 'C' } }

// Resolve only registered applications. Never interpret the Exec field or accept
// an application path from the renderer.
async function desktopEntry(id: string) {
  if (!/^[\w.+-]+\.desktop$/.test(id)) return
  for (const dir of dataDirs) {
    const file = path.join(dir, 'applications', id)
    try {
      const entry = (await readFile(file, 'utf8')).split('[Desktop Entry]')[1]?.split(/\n\[/)[0] ?? ''
      if (/^Hidden=true/m.test(entry)) return
      const name = entry.match(/^Name\[zh_CN\]=(.+)$/m)?.[1] || entry.match(/^Name=(.+)$/m)?.[1]
      if (name) return { file, name: name.trim(), icon: entry.match(/^Icon=(.+)$/m)?.[1]?.trim() }
    } catch { /* Try the next XDG application directory. */ }
  }
}

// Only send small local images to an <img>, never raw SVG markup or a file URL.
async function linuxIcon(icon?: string) {
  if (!icon) return
  const candidates: string[] = []
  if (path.isAbsolute(icon)) candidates.push(icon)
  else if (/^[\w.+-]+$/.test(icon)) {
    const name = icon.replace(/\.(png|svg)$/i, '')
    for (const dir of dataDirs) {
      for (const size of ['48x48', '32x32', '64x64', 'scalable', '128x128', '256x256', '24x24', '16x16'])
        candidates.push(path.join(dir, 'icons/hicolor', size, 'apps', name + (size === 'scalable' ? '.svg' : '.png')))
      candidates.push(path.join(dir, 'pixmaps', name + '.png'), path.join(dir, 'pixmaps', name + '.svg'))
    }
  }
  for (const file of candidates) {
    if (!/\.(png|svg)$/i.test(file)) continue
    try {
      const info = await stat(file)
      if (!info.isFile() || !info.size || info.size > 512 * 1024) continue
      const bytes = await readFile(file)
      const type = /\.svg$/i.test(file) ? 'svg+xml' : 'png'
      return 'data:image/' + type + ';base64,' + bytes.toString('base64')
    } catch { /* Try the next icon size. */ }
  }
}

async function contentType(file: string) {
  const info = await exec('gio', ['info', '-a', 'standard::content-type', file], gioOptions)
  return info.stdout.match(/standard::content-type:\s*([\w.+-]+\/[\w.+-]+)/)?.[1]
}

async function linuxApps(mime: string) {
  const { stdout } = await exec('gio', ['mime', mime], gioOptions)
  const preferred = stdout.match(/^Default application for .*?:\s+([\w.+-]+\.desktop)\s*$/m)?.[1]
  const ids = new Set(stdout.match(/[\w.+-]+\.desktop(?=\s|$)/g) ?? [])
  const entries = await Promise.all([...ids].slice(0, 12).map(async id => {
    const entry = await desktopEntry(id)
    if (entry) return { ...entry, id, preferred: id === preferred }
  }))
  return entries.filter(item => item !== undefined).sort((a,b) => Number(b.preferred) - Number(a.preferred))
}

// Resolve the application itself, not the document's generic file-type icon.
const macLookup = `ObjC.import('AppKit')
function run(argv) {
  const url = $.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL($.NSURL.fileURLWithPath(argv[0]))
  const path = ObjC.unwrap(url.path)
  if (!path) return 'null'
  return JSON.stringify({path, name: ObjC.unwrap($.NSFileManager.defaultManager.displayNameAtPath(path))})
}`
const windowsLookup = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -Namespace Cognia -Name Association -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("Shlwapi.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern int AssocQueryStringW(uint flags, uint kind, string ext, string verb, System.Text.StringBuilder output, ref uint length);
'@
function Lookup([uint32]$kind) {
  [uint32]$length = 32768
  $buffer = New-Object System.Text.StringBuilder 32768
  if ([Cognia.Association]::AssocQueryStringW(0, $kind, $env:COGNIA_EXTENSION, 'open', $buffer, [ref]$length) -eq 0) {
    $buffer.ToString()
  }
}
@{path=(Lookup 2); name=(Lookup 4)} | ConvertTo-Json -Compress`

async function nativeDefault(file: string): Promise<FileApp[]> {
  const result = process.platform === 'darwin'
    ? await exec('/usr/bin/osascript', ['-l', 'JavaScript', '-e', macLookup, file], options)
    : await exec(path.join(system, 'WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', windowsLookup],
      { ...options, timeout: 6000, env: { ...process.env, COGNIA_EXTENSION: path.extname(file) } })
  const item = JSON.parse(result.stdout.trim())
  if (!item?.name && !item?.path) return []
  const name = item.name || path.parse(item.path).name
  const image = item.path && await app.getFileIcon(item.path, { size: 'normal' }).catch(() => undefined)
  return [{ id: 'default', name, preferred: true, icon: image && !image.isEmpty() ? image.toDataURL() : undefined }]
}

// Share lookups between simultaneously mounted history cards. Launches never
// use cached associations, and opening the menu refreshes the current default.
const cache = new Map<string, { expires: number, value: Promise<FileApp[]> }>()
export async function fileApps(file: string, refresh = false): Promise<FileApp[]> {
  const key = process.platform === 'linux' ? await contentType(file) : path.extname(file).toLowerCase()
  if (!key) return []
  const cached = cache.get(key)
  if (!refresh && cached && cached.expires > Date.now()) return cached.value
  const value = process.platform === 'linux'
    ? linuxApps(key).then(items => Promise.all(items.map(async ({ id, name, preferred, icon }) =>
        ({ id, name, preferred, icon: await linuxIcon(icon) }))))
    : nativeDefault(file)
  if (cache.size >= 32) cache.delete(cache.keys().next().value!)
  cache.set(key, { expires: Date.now() + 30000, value })
  try { return await value }
  catch (error) {
    if (cache.get(key)?.value === value) cache.delete(key)
    throw error
  }
}

// GUI apps may keep their launcher's stdio open until the last window closes.
// Wait for the launcher's exit, without attaching pipes to the application.
function launch(command: string, args: string[], fd?: number) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { stdio: fd === undefined ? 'ignore' : ['ignore', 'ignore', 'ignore', fd] })
    child.once('error', reject)
    child.once('exit', code => code === 0 ? resolve() : reject(new Error('无法启动应用，请尝试其他打开方式')))
  })
}

export async function openDefault(file: string) {
  if (process.platform === 'linux') {
    try { return await launch('gio', ['open', file]) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  const error = await shell.openPath(file)
  if (error) throw new Error('无法打开文件，请选择其他打开方式')
}

export async function openWith(file: string, id?: string) {
  if (id) {
    if (process.platform !== 'linux') throw new Error('打开方式已失效')
    const mime = await contentType(file)
    const entry = mime && (await linuxApps(mime)).find(item => item.id === id)
    if (!entry) throw new Error('打开方式已失效')
    return launch('gio', ['launch', entry.file, file])
  }
  if (process.platform === 'win32') {
    await exec(path.join(system, 'rundll32.exe'), ['shell32.dll,OpenAs_RunDLL', file])
  } else if (process.platform === 'darwin') {
    const { stdout } = await exec('/usr/bin/osascript', ['-e',
      'try\nreturn POSIX path of (choose application with prompt "选择打开方式" as alias)\nend try'])
    if (stdout.trim()) await exec('/usr/bin/open', ['-a', stdout.trim(), file])
  } else {
    // OpenURI does not support file: URIs. Pass an actual Unix FD to OpenFile.
    const handle = await open(file, 'r')
    try {
      await launch('gdbus', ['call', '--session', '--dest', 'org.freedesktop.portal.Desktop',
        '--object-path', '/org/freedesktop/portal/desktop', '--method', 'org.freedesktop.portal.OpenURI.OpenFile',
        '', '3', "{'ask': <true>}"], handle.fd)
    } finally { await handle.close() }
  }
}
