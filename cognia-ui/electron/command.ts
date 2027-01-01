import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { access, stat, mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { officeRuntime } from './office.ts'
import type { Args } from './agent.ts'

export interface Command {
  program: string
  args: string[]
  elevated: boolean
  office?: boolean
}

const systemPath = '/usr/sbin:/usr/bin:/sbin:/bin'
const unsafe = /[\0\u202a-\u202e\u2066-\u2069]/

// Resolve before displaying the approval. An elevated bare name must not be
// looked up in a workspace, shell profile or user-writable PATH.
export async function prepareCommand(input: Args, officeScript?: string): Promise<Command> {
  const argv = input.args ?? []
  if (!Array.isArray(argv) || argv.length > 64 || argv.some(a => typeof a !== 'string' || unsafe.test(a)))
    throw new Error('命令参数必须为字符串数组，最多 64 项')
  if (input.elevated !== undefined && typeof input.elevated !== 'boolean')
    throw new Error('elevated 必须是布尔值')
  let program = input.program
  if (typeof program !== 'string' || !program.trim() || unsafe.test(program)) throw new Error('程序名无效')
  const args: string[] = [...argv]
  let elevated = input.elevated === true
  const wrapper = (file: string) => path.basename(file).toLowerCase().replace(/\.exe$/, '')
  if (['sudo', 'pkexec'].includes(wrapper(program))) {
    elevated = true
    if (args[0] === '--') args.shift()
    program = args.shift()
  }
  if (typeof program !== 'string' || !program.trim() || program.startsWith('-') ||
      ['sudo', 'pkexec', 'su', 'runas', 'doas'].includes(wrapper(program)))
    throw new Error('请直接指定目标程序和 elevated: true，不能传递密码、用户或提权选项')
  if (!elevated && officeScript && /^(?:python3?|soffice|libreoffice)(?:\.exe)?$/i.test(program)) {
    const { python, binary } = officeRuntime(officeScript)
    if (/^python/i.test(program)) return { program: python, args: ['-s', '-B', '-X', 'utf8', ...args], elevated }
    if (args.some(arg => /^-env:/i.test(arg))) throw new Error('内置 LibreOffice 使用隔离配置，不支持 -env 参数')
    return { program: binary, args, elevated, office: true }
  }
  if (!elevated) return { program, args, elevated }
  if (/[\r\n]/.test(program) || args.some(a => /[\r\n]/.test(a))) throw new Error('管理员命令不支持多行参数')
  if (!path.isAbsolute(program) && /[\\/:]/.test(program))
    throw new Error('管理员程序必须使用绝对路径或系统程序名')

  let candidates: string[]
  if (process.platform === 'win32') {
    const exe = /\.exe$/i.test(program) ? program : program + '.exe'
    const file = path.isAbsolute(exe) ? exe : path.win32.join(windowsSystem(), exe)
    if (!/^[a-z]:\\/i.test(file) || /[:"*?]/.test(file.slice(2))) throw new Error('管理员程序必须是本地 EXE 文件')
    candidates = [file]
  } else {
    candidates = path.isAbsolute(program) ? [program] : systemPath.split(':').map(dir => path.join(dir, String(program)))
  }
  for (const file of candidates) {
    try {
      await access(file, constants.X_OK)
      if ((await stat(file)).isFile()) return { program: file, args, elevated }
    } catch { /* Try the next system directory. */ }
  }
  throw new Error('找不到可执行的管理员程序，请使用本机程序的绝对路径')
}

function windowsSystem() {
  if (!process.env.SystemRoot) throw new Error('无法定位 Windows 系统目录')
  return path.win32.join(process.env.SystemRoot, 'System32')
}

// Windows ShellExecute takes one command line. Follow the Windows argv
// escaping rules for quotes and backslashes, including empty arguments.
function windowsArgument(value: string) {
  return '"' + value.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/, part => part + part) + '"'
}

// The script is fixed. User data arrives separately on stdin, never as code.
// ShellExecute with the runas verb cannot redirect the elevated child's pipes.
const uac = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::InputEncoding = [System.Text.Encoding]::UTF8',
  '$request = [Console]::In.ReadToEnd() | ConvertFrom-Json',
  '$info = New-Object System.Diagnostics.ProcessStartInfo',
  '$info.UseShellExecute = $true',
  "$info.Verb = 'runas'",
  '$info.FileName = $request.program',
  '$info.Arguments = $request.arguments',
  '$info.WorkingDirectory = $request.cwd',
  'try { $p = [System.Diagnostics.Process]::Start($info); $p.WaitForExit(); exit $p.ExitCode }',
  'catch { if ($_.Exception.GetBaseException().NativeErrorCode -eq 1223) { exit 1223 }; throw }',
].join('\n')

// Pass arguments to the static AppleScript as data and quote each one for sh.
const macAuthorization = [
  'on run argv',
  'set cmd to "cd " & quoted form of (item 1 of argv) & " && exec"',
  'repeat with i from 2 to count of argv',
  'set cmd to cmd & " " & quoted form of (item i of argv)',
  'end repeat',
  'do shell script cmd with administrator privileges without altering line endings',
  'end run',
].join('\n')

interface Invocation {
  executable: string
  argv: string[]
  stdin?: string
  cwd: string
}

export function invocation(command: Command, cwd: string, platform = process.platform, system?: string): Invocation {
  const { program, args, elevated } = command
  if (!elevated) return { executable: program, argv: args, cwd }
  switch (platform) {
    case 'linux':
      return { executable: '/usr/bin/pkexec', argv: ['--disable-internal-agent', '--keep-cwd', program, ...args], cwd }
    case 'darwin':
      return { executable: '/usr/bin/osascript', argv: ['-e', macAuthorization, cwd, program, ...args], cwd: '/' }
    case 'win32': {
      const directory = system ?? windowsSystem()
      return {
        executable: path.win32.join(directory, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        argv: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', uac],
        stdin: JSON.stringify({ program, arguments: args.map(windowsArgument).join(' '), cwd }),
        cwd: directory,
      }
    }
    default: throw new Error('此平台不支持系统提权')
  }
}

export function commandResult(elevated: boolean, code: number | string, stdout: string, stderr: string,
  platform = process.platform) {
  if (elevated) {
    if ((platform === 'linux' && code === 126) || (platform === 'darwin' && /\(-128\)/.test(stderr))
      || (platform === 'win32' && code === 1223)) return '系统授权已取消'
    if (platform === 'linux' && (code === 127 || code === 'ENOENT'))
      return JSON.stringify({ exit: code, elevated, stdout, stderr,
        error: '系统授权或命令执行失败，请检查 pkexec、桌面 polkit 认证代理及系统策略。' })
    if (platform === 'win32' && !stdout) stdout = 'UAC 启动的程序仅返回退出码，未捕获其输出。'
  }
  return JSON.stringify({ exit: code, elevated, stdout, stderr })
}

export async function executeCommand(command: Command, cwd: string, signal: AbortSignal) {
  if (!command.office) return launchCommand(command, cwd, signal)
  // Never reuse a running GUI instance or the user's LibreOffice profile.
  const profile = await mkdtemp(path.join(tmpdir(), 'cognia-uno-'))
  try {
    const args = ['-env:UserInstallation=' + pathToFileURL(profile).href, '--headless', ...command.args]
    return await launchCommand({ ...command, args }, cwd, signal, profile)
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 3 })
  }
}

function launchCommand(command: Command, cwd: string, signal: AbortSignal, profile?: string) {
  signal.throwIfAborted()
  const launch = invocation(command, cwd)
  const { elevated } = command
  return new Promise<string>((resolve, reject) => {
    const child = execFile(launch.executable, launch.argv, {
      cwd: launch.cwd, signal, timeout: elevated ? 120000 : command.office ? 90000 : 30000,
      killSignal: 'SIGKILL', maxBuffer: 128 * 1024,
      shell: false, windowsHide: true,
      env: {
        PATH: elevated ? (process.platform === 'win32' ? windowsSystem() : systemPath) : process.env.PATH,
        LANG: process.env.LANG, SystemRoot: process.env.SystemRoot,
        ...(profile && { HOME: profile, USERPROFILE: profile, TEMP: profile, TMP: profile, TMPDIR: profile }),
      },
    }, (err, stdout, stderr) => {
      if (signal.aborted) return reject(signal.reason)
      if (err?.killed) return reject(new Error('命令超时或已中断，请检查程序是否仍在运行'))
      const code = err ? err.code ?? 'failed' : 0
      resolve(commandResult(elevated, code, stdout, stderr || (err && typeof code !== 'number' ? err.message : '')))
    })
    child.stdin?.on('error', () => { /* execFile reports launch errors. */ })
    child.stdin?.end(launch.stdin)
  })
}
