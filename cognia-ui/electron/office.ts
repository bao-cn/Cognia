import { execFile } from 'node:child_process'
import { constants, existsSync } from 'node:fs'
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Args } from './agent.ts'
import paths from './office-paths.json' with { type: 'json' }

const limit = 32 * 1024 * 1024

async function readDocument(file: string) {
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0))
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.nlink !== 1 || !info.size || info.size > limit)
      throw new Error('仅支持 32 MiB 以内的普通 Office 文件')
    return await handle.readFile()
  } finally { await handle.close() }
}

export function officeRuntime(script: string) {
  const folder = path.dirname(script)
  const root = path.basename(folder) === 'electron'
    ? path.join(folder, '..', '.office-runtime', process.platform + '-' + process.arch)
    : path.join(folder, 'office-runtime')
  const platform = process.platform
  if (platform !== 'darwin' && platform !== 'linux' && platform !== 'win32')
    throw new Error('当前平台不支持内置 Office')
  const python = path.join(root, paths[platform].python)
  const binary = path.join(root, paths[platform].binary)
  if (!existsSync(python) || !existsSync(binary))
    throw new Error('缺少内置 Office 运行时，请重新安装客户端。开发环境请先执行 pnpm office:prepare')
  return { python, binary }
}

function worker(folder: string, request: Args, signal: AbortSignal, script: string) {
  const { python, binary } = officeRuntime(script)
  return new Promise<string>((resolve, reject) => {
    const child = execFile(python, ['-s', '-B', '-X', 'utf8', script], {
      cwd: folder, signal, timeout: 90000, maxBuffer: 2 * 1024 * 1024, windowsHide: true,
      env: {
        PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, LANG: process.env.LANG,
        HOME: folder, USERPROFILE: folder, TMPDIR: folder, TMP: folder, TEMP: folder,
        COGNIA_SOFFICE: binary,
      },
    }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`${request.operation} (${request.extension} → ${request.format || '读取'}) ` +
        (stderr.trim().slice(-500) || 'Office 处理超时或无法启动，请检查内置 Office 组件')))
      resolve(stdout.trim())
    })
    child.stdin?.on('error', () => { /* execFile reports worker startup errors */ })
    child.stdin?.end(JSON.stringify(request))
  })
}

const families = [['.docx', '.odt'], ['.xlsx', '.ods'], ['.pptx', '.odp']]

export async function runOffice(file: string, args: Args, operation: 'office_read' | 'office_edit' | 'office_create' | 'office_convert',
  signal: AbortSignal, destination: (name: string) => Promise<string>, script: string,
  resolveImage: (name: string) => Promise<string>) {
  const output = typeof args.output === 'string' ? args.output : ''
  const writing = operation !== 'office_read'
  const create = operation === 'office_create'
  const format = writing ? path.extname(output).toLowerCase() : ''
  const extension = create ? format : path.extname(file).toLowerCase()
  const family = families.find(items => items.includes(extension))
  if (!family) throw new Error('支持 DOCX、XLSX、PPTX、ODT、ODS、ODP 文件')
  if (operation === 'office_convert') {
    if (format !== '.pdf' && (!family.includes(format) || format === extension))
      throw new Error('仅支持同类格式互转或导出 PDF')
  } else if (writing && format !== extension) throw new Error('请指定同格式的新文件路径 output，转换请使用 office_convert')
  if (writing && existsSync(await destination(output))) throw new Error('输出文件已存在，请换用新文件名')
  const folder = await mkdtemp(path.join(tmpdir(), 'cognia-office-'))
  try {
    if (!create) await writeFile(path.join(folder, 'input' + extension), await readDocument(file), { mode: 0o600 })
    const images: string[] = []
    if ((create || operation === 'office_edit') && args.images !== undefined) {
      if (!Array.isArray(args.images) || args.images.length > 16) throw new Error('图片列表无效')
      let total = 0
      for (const image of args.images) {
        if (typeof image !== 'string') throw new Error('图片路径无效')
        const bytes = await readDocument(await resolveImage(image))
        if ((total += bytes.length) > limit) throw new Error('图片总大小超过 32 MiB')
        const suffix = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? '.png'
          : bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? '.jpg' : ''
        if (!suffix) throw new Error('仅支持 PNG 或 JPEG 图片')
        const name = 'image-' + images.length + suffix
        await writeFile(path.join(folder, name), bytes, { mode: 0o600 })
        images.push(name)
      }
    }
    const result = await worker(folder, { ...args, images, extension, operation, format }, signal, script)
    signal.throwIfAborted()
    if (!writing) return result
    const meta = JSON.parse(result)
    if (!meta.verified) throw new Error('Office 输出未通过验证')
    const saved = await readDocument(path.join(folder, 'output' + format))
    const target = await destination(output)
    signal.throwIfAborted()
    await writeFile(target, saved, { flag: 'wx', mode: 0o600 })
    return JSON.stringify({ output, bytes: saved.length, ...meta })
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 3 })
  }
}
