import { runOffice } from './office.ts'
import { prepareCommand, executeCommand, type Command } from './command.ts'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import type { Args, NativeName } from './agent.ts'

export function calculate(expression: string) {
  if (!expression || expression.length > 256) throw new Error('表达式长度无效')
  let at = 0
  function spaces() { while (/\s/.test(expression.charAt(at))) at++ }
  function parse(min: number): number {
    spaces()
    const first = expression.charAt(at)
    let n: number
    if (first === '(') {
      at++
      n = parse(0)
      spaces()
      if (expression.charAt(at++) !== ')') throw new Error('缺少右括号')
    } else if (first === '-' || first === '+') {
      at++
      n = (first === '-' ? -1 : 1) * parse(3)
    } else {
      const number = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(expression.slice(at))
      if (!number) throw new Error('需要数字')
      n = Number(number[0])
      at += number[0].length
    }
    for (;;) {
      spaces()
      const op = expression.charAt(at)
      const precedence = ({ '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 3 } as Record<string, number>)[op]
      if (!precedence || precedence < min) return n
      at++
      const right = parse(op === '^' ? precedence : precedence + 1)
      n = op === '+' ? n + right : op === '-' ? n - right : op === '*' ? n * right
        : op === '/' ? n / right : op === '%' ? n % right : n ** right
      if (!Number.isFinite(n)) throw new Error('计算结果无效')
    }
  }
  const value = parse(0)
  if (at !== expression.length || !Number.isFinite(value)) throw new Error('表达式无效')
  return String(value)
}

function field(args: Args, key: string, empty = false) {
  const value = args[key]
  if (typeof value !== 'string' || (!empty && !value.trim()) || value.includes('\0')) throw new Error('参数无效 ' + key)
  return value
}

async function target(root: string, relative: string, create: boolean) {
  if (path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..') || relative.includes(':'))
    throw new Error('仅允许工作目录内的相对路径')
  if (await realpath(root) !== root) throw new Error('工作目录已改变')
  const parts = path.relative(root, path.resolve(root, relative)).split(path.sep).filter(Boolean)
  let file = root
  for (const [i, part] of parts.entries()) {
    file = path.join(file, part)
    if (part === '..') throw new Error('路径越界')
    try {
      const info = await lstat(file)
      if (info.isSymbolicLink() || (info.isFile() && info.nlink > 1)) throw new Error('不允许访问链接')
      if (!info.isFile() && !info.isDirectory()) throw new Error('不支持特殊文件')
    } catch (e) {
      if (!create || i !== parts.length - 1 || (e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
  }
  return file
}

export async function runNative(root: string, name: NativeName, args: Args, signal: AbortSignal,
  officeScript = path.resolve('electron/office.py'), outputRoot = root, approvedCommand?: Command) {
  signal.throwIfAborted()
  if (name === 'calculate') return calculate(field(args, 'expression'))
  const relative = args.path === undefined ? '.' : field(args, 'path')
  const file = await target(root, relative, name === 'write_file' || name === 'make_directory')
  signal.throwIfAborted()
  switch (name) {
    case 'office_read':
    case 'office_edit':
    case 'office_convert':
    case 'office_create':
      return runOffice(file, args, name, signal, output => target(outputRoot, output, true),
        officeScript, image => target(root, image, false))
    case 'list_directory':
    case 'list_files': {
      const entries = await readdir(file, { withFileTypes: true })
      return JSON.stringify(entries.filter(e => (name === 'list_directory' || e.isFile())
        && (!args.contains || e.name.includes(field(args, 'contains')))).slice(0, 300)
        .map(e => ({ name: e.name, type: e.isDirectory() ? 'directory' : e.isFile() ? 'file' : 'other' })))
    }
    case 'file_info': {
      const stat = await lstat(file)
      return JSON.stringify({ type: stat.isDirectory() ? 'directory' : 'file', bytes: stat.size, modified: stat.mtime })
    }
    case 'make_directory':
      await mkdir(file)
      return '已创建目录 ' + relative
    case 'run_command': {
      const command = approvedCommand ?? await prepareCommand(args, officeScript)
      if (command.elevated && !approvedCommand) throw new Error('管理员命令必须先获得本次批准')
      return executeCommand(command, file, signal)
    }
    case 'write_file':
    case 'edit_file':
    case 'read_file':
    case 'search_text': {
      if (name !== 'read_file' && name !== 'search_text' && /\.(docx|pptx|xlsx|odt|odp|ods|pdf)$/i.test(file))
        throw new Error('不能用文本工具写入二进制文档，请使用 Office 工具')
      const replacement = name === 'write_file' ? field(args, 'content', true) : undefined
      const flags = name === 'write_file' ? constants.O_CREAT | constants.O_WRONLY
        : name === 'edit_file' ? constants.O_RDWR : constants.O_RDONLY
      const handle = await open(file, flags | (constants.O_NOFOLLOW || 0), 0o600)
      try {
        const stat = await handle.stat()
        if (!stat.isFile() || stat.nlink !== 1) throw new Error('仅支持无硬链接的普通文件')
        if (name === 'read_file' || name === 'search_text') {
          if (stat.size > 512 * 1024 * 1024) throw new Error('文本文件不能超过 512 MiB')
          return await scanText(handle, name === 'search_text' ? field(args, 'query') : undefined, args, signal)
        }
        if (stat.size > 2 * 1024 * 1024)
          throw new Error('仅支持不超过 2 MiB 的普通文本文件')
        let content: string
        if (replacement !== undefined) {
          content = replacement
        } else if (args.appendLines !== undefined) {
          if (args.expectedBytes !== stat.size || !Array.isArray(args.appendLines) || !args.appendLines.length ||
            !args.appendLines.every(line => typeof line === 'string') || 'oldText' in args || 'newText' in args)
            throw new Error('追加前请核对文件字节数并提供 appendLines 和 expectedBytes')
          const bytes = await handle.readFile()
          new TextDecoder('utf-8', { fatal: true }).decode(bytes)
          if (bytes.includes(0)) throw new Error('不支持二进制文件')
          const suffix = Buffer.from((bytes.length && bytes.at(-1) !== 10 ? '\n' : '') + args.appendLines.join('\n'))
          if (!suffix.length || bytes.length + suffix.length > 2 * 1024 * 1024) throw new Error('追加内容无效或文件过大')
          signal.throwIfAborted()
          await handle.writeFile(suffix)
          return JSON.stringify({ path: relative, bytes: bytes.length + suffix.length })
        } else {
          const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await handle.readFile())
          if (text.includes('\0')) throw new Error('不支持二进制文件')
          const old = field(args, 'oldText')
          if (!text.includes(old) || text.indexOf(old) !== text.lastIndexOf(old)) throw new Error('原文必须恰好出现一次')
          content = text.replace(old, () => field(args, 'newText', true))
        }
        signal.throwIfAborted()
        const bytes = Buffer.from(content)
        if (bytes.length > 2 * 1024 * 1024) throw new Error('文件过大')
        let written = 0
        while (written < bytes.length) {
          written += (await handle.write(bytes, written, bytes.length - written, written)).bytesWritten
        }
        await handle.truncate(bytes.length)
        return '已保存 ' + relative + ' (' + bytes.length + ' bytes)'
      } finally { await handle.close() }
    }
    default: throw new Error('未知本地工具')
  }
}

// Stream on the already validated descriptor, without a shell or a second
// path lookup. Keep only a bounded overlap for matches spanning chunks.
async function scanText(handle: import('node:fs/promises').FileHandle, query: string | undefined,
  args: Args, signal: AbortSignal) {
  const offset = Number(args.offset ?? 0)
  const start = Number(args.startLine ?? 1)
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(start) || start < 1)
    throw new Error('无效偏移量或行号')
  if (query !== undefined && (!query || query.length > 512 || query.includes('\n'))) throw new Error('请提供单行关键词（最多 512 字符）')
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  const buffer = Buffer.alloc(65536)
  let cursor = 0, line = 1, tail = '', result = '', matched = false
  while (true) {
    signal.throwIfAborted()
    const { bytesRead } = await handle.read(buffer)
    const text = decoder.decode(buffer.subarray(0, bytesRead), { stream: bytesRead > 0 })
    if (text.includes('\0')) throw new Error('不支持二进制文件')
    if (!query) {
      result += text.slice(Math.max(0, offset - cursor))
      cursor += text.length
      if (result.length > 5800) {
        const end = /[\uD800-\uDBFF]/.test(result.charAt(5799)) ? 5799 : 5800
        return result.slice(0, end) + '\n[nextOffset=' + (offset + end) + ']'
      }
    } else {
      const parts = text.split('\n')
      for (let i = 0; i < parts.length; i++) {
        const continued = i === parts.length - 1 && bytesRead > 0
        if (!matched && line >= start) {
          const value = tail + parts[i]
          const at = value.indexOf(query)
          if (at >= 0 && (!continued || value.length >= at + query.length + 180)) {
            result += line + ': ' + (at > 180 ? '…' : '') + value.slice(Math.max(0, at - 180), at + query.length + 180) +
              (value.length > at + query.length + 180 ? '…' : '') + '\n'
            if (result.length > 4800) return result + '[nextLine=' + (line + 1) + ']'
            matched = true
          }
          tail = continued ? value.slice(-query.length - 360) : ''
        }
        if (!continued) { line++; matched = false; tail = '' }
      }
    }
    if (!bytesRead) return query ? result.trimEnd() || '无匹配行' : result
  }
}
