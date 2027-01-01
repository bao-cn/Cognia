import { renderDiagram } from './diagram-render'
import { isOutputImage } from '../src/lib/output-image'
import { previewImage, saveImages, type PluginImage } from './output-images'
import { app, safeStorage, BrowserWindow, Notification, dialog, ipcMain, net, session, shell, type IpcMainInvokeEvent } from 'electron'
import path from 'node:path'
import { writeFile } from 'node:fs/promises'
import { localSkills, temporaryFolder, conversationFolder, isScratch, registerOutput, registeredFile, persistOutputs, restoreOutputs, revokeRemovedOutputs, type OutputTurn, downloadData, cleanupResearch } from './local-files'
import { fileApps, openDefault, openWith } from './output-apps'
import { commandOutputs, trackWriter } from './command-outputs'
import { randomUUID } from 'node:crypto'
import { windowStyle, setupWindowStyle, setCaptionTheme } from './window-style'
import { scopeAction } from './scope'
import { directory, workspace, pickFolders, type WorkspaceAction } from './workspace'
import { approvalReason, permission, restrictMode, webApprovalReason, type ApprovalMode, type ApprovalRequest, type DesktopPolicy, type WorkspaceEntry } from './policy'
import { oauthBroker } from './mcp-oauth'
import { PluginStore } from './mcp-store'
import { pluginTask } from './mcp-task'
import type { PluginAction } from '../src/lib/plugin-catalog'
import { desktopSession, secureStorageAvailable } from './desktop-session'
import { rendererTrust } from './renderer-trust'
import { mobileGrant } from './mobile-grant'
import { MobileLink, localApi, mobileAddresses, type MobileResponse } from './mobile-link'
import defaults from '../../src/main/resources/prompts/agent.json' with { type: 'json' }
import { officeRuntime } from './office'
import { prepareCommand } from './command'
import { runNative } from './native'
import type { AgentNotice, Args, NativeName } from './agent'

declare const __COGNIA_DESKTOP_API__: string
const api = new URL(__COGNIA_DESKTOP_API__)
const devServerUrl = app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL
const entry = path.join(__dirname, '../dist/index.html')
const trusted = rendererTrust(entry, devServerUrl)

function openExternal(url: string) {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
}

const officeScript = app.isPackaged ? path.join(process.resourcesPath, 'office.py')
  : path.join(__dirname, '../electron/office.py')
let mainWindow: BrowserWindow | null = null

interface PendingApproval {
  id: string
  notified?: boolean
  notification?: Notification
  decide: (allow: boolean) => void
}
interface AgentRun {
  id: string
  account: string
  controller: AbortController
  space: WorkspaceEntry
  temporary: boolean
  localData: boolean
  files: Map<string, string>
  history?: OutputTurn
  plugin?: ReturnType<typeof pluginTask>
  approval?: PendingApproval
}

const runs = new Map<string, AgentRun>()
function stop(id: string) {
  const task = runs.get(id)
  if (!task) return
  runs.delete(id)
  task.controller.abort()
}
const notices = new Set<Notification>()
const registries = new Map<string, PluginStore>()
const configuring = new Map<string, AbortController>()
function registry(account:string) {
  const dir = directory(account,api.href)
  let store = registries.get(dir)
  if (!store) {
    store = new PluginStore(dir, {
      async seal(data) {
        if (!await secureStorageAvailable()) return
        const encrypted = await safeStorage.encryptStringAsync(data)
        if (process.platform === 'linux' && encrypted.toString('ascii',0,3) === 'v10') return
        return encrypted.toString('base64')
      },
      async open(data) {
        if (!await secureStorageAvailable()) throw new Error('系统密钥环不可用')
        return (await safeStorage.decryptStringAsync(Buffer.from(data,'base64'))).result
      },
    })
    registries.set(dir,store)
  }
  return store
}

function stopAll() {
  disconnectMobile(false)
  for (const controller of configuring.values()) controller.abort()
  configuring.clear()
  for (const store of registries.values()) store.dispose()
  registries.clear()
  for (const notice of notices) notice.close()
  notices.clear()
  for (const id of runs.keys()) stop(id)
}
function pendingApproval(id: string) {
  for (const task of runs.values()) {
    if (task.approval?.id === id) return task.approval
  }
}

function sender(event: IpcMainInvokeEvent) {
  if (!mainWindow || event.sender !== mainWindow.webContents ||
    event.senderFrame !== event.sender.mainFrame || !trusted(event.senderFrame.url))
    throw new Error('非法工具调用来源')
  return mainWindow
}

const login = desktopSession(api)
const grant = mobileGrant(api)
let mobile: MobileLink | undefined
let mobileGeneration = 0
const replies = new Map<string, (value: MobileResponse) => void>()
function disconnectMobile(revoke = true) {
  mobileGeneration++
  mobile?.close(revoke)
  mobile = undefined
}
ipcMain.handle('mobile:addresses', event => {
  sender(event)
  return mobileAddresses(api)
})
function attachMobile(win: BrowserWindow, persistent: boolean) {
  const link = new MobileLink((state, message) => new Promise((resolve, reject) => {
    const key = randomUUID()
    const timeout = setTimeout(() => { replies.delete(key); reject(new Error('客户端未响应')) }, 12000)
    replies.set(key, answer => { clearTimeout(timeout); replies.delete(key); resolve(answer) })
    win.webContents.send('mobile:request', key, state.id, message)
  }), state => {
    if (mobile !== link) return
    if (!state) {
      mobile = undefined
      for (const reply of replies.values()) reply({ error: '配对已结束' })
    }
    if (!win.isDestroyed()) win.webContents.send('mobile:status', state)
  }, api, localApi(api) ? fetch : (url, options) => net.fetch(String(url), options), persistent ? grant : undefined)
  mobile = link
  return link
}

ipcMain.handle('mobile:resume', async (event, account: string, token: string) => {
  const win = sender(event)
  const generation = mobileGeneration
  const saved = mobile ? undefined : await grant.load(account)
  if (!saved && !mobile) return
  const policy = await desktopPolicy(token)
  if (generation !== mobileGeneration || sender(event) !== win || policy.account !== account) return
  if (!mobile && saved) attachMobile(win, true).restore(saved)
  await mobile?.reconnect(account, token)
})
ipcMain.handle('mobile:open', async (event, account: string, token: string) => {
  const win = sender(event)
  const addresses = mobileAddresses(api).map(item => item.address)
  if (mobile || !addresses.length) throw new Error('请检查网络或先断开已有连接')
  const generation = ++mobileGeneration
  const policy = await desktopPolicy(token)
  if (policy.account !== account) throw new Error('登录账户已变更')
  const { entries } = await workspace(account, api.href, 'get')
  if (!entries.some(e => !e.archived)) throw new Error('工作空间不可用')
  const persistent = await secureStorageAvailable().catch(() => false)
  if (generation !== mobileGeneration || sender(event) !== win) return
  const link = attachMobile(win, persistent)
  try { await link.open(addresses, account, token) }
  catch (error) { link.close(); throw error }
  if (mobile !== link) link.close()
})
ipcMain.on('mobile:event', (event, id: string, data: string) => {
  if (event.sender === mainWindow?.webContents && event.senderFrame === mainWindow.webContents.mainFrame)
    void mobile?.push(id, data)
})
ipcMain.handle('mobile:file', async (event, account: string, id: string) => {
  sender(event)
  if (!mobile) throw new Error('手机连接已断开')
  return (await downloadData(id, account)).data
})
ipcMain.handle('mobile:approve', (event, id: string) => {
  sender(event)
  return mobile?.approve(id)
})
ipcMain.handle('mobile:close', event => {
  sender(event)
  disconnectMobile()
})
ipcMain.handle('mobile:reply', (event, key: string, result: MobileResponse) => {
  sender(event)
  replies.get(key)?.(result)
})
ipcMain.handle('session:enroll', (event, access: string, refresh: string) => {
  sender(event)
  return login.enroll(access, refresh)
})
ipcMain.handle('session:restore', event => {
  sender(event)
  return login.restore()
})
ipcMain.handle('session:forget', async event => {
  sender(event)
  disconnectMobile()
  stopAll()
  try { grant.remove() } finally { await login.forget() }
})

function noticeLabel(value: string, limit: number) {
  const text = value.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069\s]+/g, ' ').trim()
  return text.length <= limit ? text : text.slice(0, limit - 1) + '…'
}

ipcMain.handle('agent:notify', (event, notice: AgentNotice) => {
  const win = sender(event)
  const { approvalId, title, workspace } = notice
  const approval = approvalId ? pendingApproval(approvalId) : undefined
  if (approvalId && (!approval || approval.notified)) return false
  if (!approval && win.isFocused() && !win.isMinimized()) return false
  if (approval) approval.notified = true
  if (Notification.isSupported()) {
    const notification = new Notification({
      title: (approval ? '等待授权' : '任务完成') + ' · ' + noticeLabel(title, 60),
      body: noticeLabel(workspace, 60) + (approval ? ' · 点击返回对话并完成授权，任务才能继续。' : ' · 点击查看结果。'),
      silent: true,
    })
    notices.add(notification)
    const release = () => notices.delete(notification)
    notification.once('close', release)
    notification.once('failed', release)
    notification.once('click', () => {
      if (!notices.delete(notification) || win.isDestroyed() || (approvalId && !pendingApproval(approvalId))) return
      win.webContents.send('agent:open-task', notice)
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    })
    if (approval) approval.notification = notification
    notification.show()
  }
  return true
})

// Serialize short settings reads/writes with taking a run's folder snapshot.
// Tool execution, policy requests and approval waits never hold this queue.
let workspaceQueue = Promise.resolve()
function withWorkspace<T>(operation: () => Promise<T>) {
  const result = workspaceQueue.then(operation)
  workspaceQueue = result.then(() => {}, () => {})
  return result
}
ipcMain.handle('agent:pick-folders', (event, account: string, append: boolean) =>
  pickFolders(sender(event), account, api.href, append))

ipcMain.handle('agent:workspace', (event, account: string, action: WorkspaceAction) => {
  sender(event)
  return withWorkspace(async () => {
    let affected: string | undefined
    if (typeof action === 'object') {
      if ('configure' in action) affected = action.configure
      else if ('remove' in action) affected = action.remove
      else if ('archive' in action && action.archived) affected = action.archive
    } else if (action !== 'get' && action !== 'reset') {
      affected = (await workspace(account, api.href, 'get')).id
    }
    if (affected && [...runs.values()].some(task => task.account === account && task.space.id === affected))
      throw new Error('该工作空间仍有任务运行，暂时无法修改目录、权限或归档删除')
    const result = await workspace(account, api.href, action)
    if (typeof action === 'object' && ('configure' in action || 'remove' in action))
      revokeRemovedOutputs(account, result.entries)
    return result
  })
})
async function desktopPolicy(token: string, signal?: AbortSignal): Promise<DesktopPolicy> {
  if (!token) throw new Error('请先登录')
  const timeout = AbortSignal.timeout(10000)
  const response = await net.fetch(api.href.replace(/\/$/, '') + '/chat/tools/desktop', {
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error', cache: 'no-store', credentials: 'omit',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  if (!response.ok) throw new Error('无法确认站点工具权限，请检查登录状态或后端版本')
  const { code, data } = await response.json()
  if (code !== 0 || !Array.isArray(data?.allowed) || typeof data.plan !== 'string' || typeof data.answer !== 'string')
    throw new Error('站点工具配置无效')
  return data
}

ipcMain.handle('agent:plugins', async (event, account:string, action:PluginAction, token:string) => {
  sender(event)
  const live = await desktopPolicy(token)
  if (live.account !== account) throw new Error('账号已变更，请重新登录或更新后端')
  const allowed = live.allowed.includes('mcp_list') && live.allowed.includes('mcp_call')
  const stdio = allowed && live.allowed.includes('run_command')
  const store = registry(account)
  if (action.type === 'cancel') {
    configuring.get(account)?.abort()
  } else if (action.type !== 'list') {
    if (configuring.has(account)) throw new Error('另一个插件正在配置中')
    if (!['remove','disable'].includes(action.type)) {
      if (!allowed) throw new Error('管理员已停用 MCP 插件')
      if (action.type === 'save' && action.input.transport === 'stdio' && !stdio)
        throw new Error('管理员已停用命令执行')
    }
    const controller = new AbortController()
    configuring.set(account,controller)
    try {
      await store.configure(action,AbortSignal.any([controller.signal,AbortSignal.timeout(150000)]),
        url => shell.openExternal(url),oauthBroker(api,token))
    } catch (error) {
      if (controller.signal.aborted) throw new Error('已取消连接')
      throw error
    } finally {
      if (configuring.get(account) === controller) configuring.delete(account)
    }
  }
  const plugins = (await store.list()).map(plugin => ({...plugin}))
  if (allowed && live.allowed.includes('write_file')) {
    for (const plugin of plugins) {
      if (['mermaid','drawio'].includes(plugin.id) && !plugin.tools.includes('export_png'))
        plugin.tools = ['export_png',...plugin.tools]
    }
  }
  return {plugins,allowed,stdio}
})

ipcMain.handle('agent:skills', event => {
  sender(event)
  return localSkills(app.getPath('home'))
})
ipcMain.handle('agent:save', async (event, id: string, account: string) => {
  const win = sender(event)
  const { name, data } = await downloadData(id, account)
  const choice = await dialog.showSaveDialog(win, {
    title: '保存研究文件', defaultPath: path.join(app.getPath('downloads'), name),
    properties: ['showOverwriteConfirmation', 'createDirectory'],
  })
  if (choice.canceled || !choice.filePath) return false
  await writeFile(choice.filePath, data, { mode: 0o600 })
  return true
})
ipcMain.handle('agent:outputs', async (event, account: string, conversation: string, times: number[]) => {
  sender(event)
  if (typeof conversation !== 'string' || !Array.isArray(times) || times.length > 100) throw new Error('对话记录无效')
  const { entries } = await workspace(account, api.href, 'get')
  const dir = directory(account, api.href)
  // A damaged index for one turn must not hide the rest of the conversation.
  return Object.fromEntries(await Promise.all(times.map(async started =>
    [started, await restoreOutputs(dir, { conversation, started }, entries, account).catch(() => null)])))
})
ipcMain.handle('agent:image', (event, id: string, account: string) => {
  sender(event)
  return previewImage(id, account)
})
// Query the document itself. The app's executable icon belongs only to the open action.
ipcMain.handle('agent:file-icon', async (event, id: string, account: string) => {
  sender(event)
  const { file, canOpen } = await registeredFile(id, account)
  if (!canOpen && !isOutputImage(file)) return
  const image = await app.getFileIcon(file, { size: 'normal' })
  return image.isEmpty() ? undefined : image.toDataURL()
})
ipcMain.handle('agent:file-apps', async (event, id: string, account: string, refresh: boolean) => {
  sender(event)
  const { file, canOpen } = await registeredFile(id, account)
  return canOpen ? fileApps(file, refresh).catch(() => []) : []
})
ipcMain.handle('agent:file-action', async (event, id: string, account: string, action: string, application?: string) => {
  sender(event)
  const { file, canOpen } = await registeredFile(id, account)
  if (action === 'reveal') return shell.showItemInFolder(file)
  if (!canOpen) throw new Error('请在文件管理器中查看此类型的文件')
  if (action === 'choose') {
    try { return await openWith(file, application) }
    catch { throw new Error('无法使用所选应用打开，请尝试其他打开方式') }
  }
  if (action !== 'open') throw new Error('文件操作无效')
  return openDefault(file)
})
app.on('will-quit', cleanupResearch)

ipcMain.handle('agent:begin', async (event, account: string, token: string, expectedId: string, history?: OutputTurn, temporaryKey?: string) => {
  sender(event)
  const policy = await desktopPolicy(token)
  const temporary = !history
  if (temporary && (expectedId !== 'default' || typeof temporaryKey !== 'string' || !/^[a-f0-9-]{36}$/i.test(temporaryKey)))
    throw new Error('临时会话标识无效')
  try { officeRuntime(officeScript); policy.runtime = true }
  catch { policy.runtime = false }
  if (expectedId === 'default') {
    policy.plan += '\n' + (policy.prompts?.scratch || defaults.agent.scratch)
    policy.answer += '\n' + (policy.prompts?.downloads || defaults.agent.downloads)
  }
  return withWorkspace(async () => {
    const { entries } = await workspace(account, api.href, 'get')
    const entry = entries.find(item => item.id === expectedId)
    if (!entry) throw new Error('工作空间不存在，请重新打开对话')
    if (entry.archived) throw new Error('工作空间已归档，请先恢复')
    // The selected workspace may have changed while this chat was submitting.
    // Resolve only the captured ID and never accept directory paths from the page.
    const dir = directory(account, api.href)
    const roots = expectedId !== 'default' ? [...entry.roots] : [history
      ? await conversationFolder(entry.roots[0]!, dir, history.conversation)
      : await temporaryFolder(app.getPath('temp'), JSON.stringify([dir, temporaryKey]))]
    const space = { ...entry, roots }
    sender(event)
    const id = randomUUID()
    const controller = new AbortController()
    let plugin: AgentRun['plugin']
    if (policy.account === account && entry.access === 'ask' && policy.allowed.includes('mcp_list') && policy.allowed.includes('mcp_call')) {
      const store = registry(account)
      const enabled = (await store.list()).filter(p => p.enabled && (p.transport !== 'stdio' || policy.allowed.includes('run_command')))
      policy.plugins = enabled.map(({id,name}) => ({id,name}))
      plugin = pluginTask(store,enabled.map(p => p.id),controller.signal,roots[0],policy.allowed.includes('write_file') ? renderDiagram : undefined)
    }
    runs.set(id, { id, account, temporary, controller, space, plugin,
      localData: false, files: new Map(), history })
    const folders = space.roots.map((folder, i) => ({ alias: '@' + (i + 1), name: expectedId === 'default' ? 'conversation' : path.basename(folder) }))
    return { id, access: space.access, policy: { ...policy, folders } }
  })
})
ipcMain.handle('agent:end', (event, id: string) => {
  sender(event)
  stop(id)
})

function requestApproval(win: BrowserWindow, task: AgentRun, request: Omit<ApprovalRequest, 'id'>) {
  const signal = task.controller.signal
  signal.throwIfAborted()
  if (task.approval) throw new Error('已有操作等待批准')
  return new Promise<boolean>((resolve, reject) => {
    const id = randomUUID()
    const abort = () => decide(false)
    function decide(allow: boolean) {
      signal.removeEventListener('abort', abort)
      const notification = task.approval?.notification
      task.approval = undefined
      resolve(allow && !signal.aborted)
      notification?.close()
    }
    task.approval = { id, decide }
    signal.addEventListener('abort', abort, { once: true })
    try { win.webContents.send('agent:approval', task.id, { ...request, id }) }
    catch (error) {
      task.approval = undefined
      signal.removeEventListener('abort', abort)
      reject(error)
    }
  })
}
ipcMain.handle('agent:decision', (event, taskId: string, id: string, allow: boolean) => {
  sender(event)
  const pending = runs.get(taskId)?.approval
  if (pending && pending.id === id) pending.decide(allow === true)
})

ipcMain.handle('agent:web', async (event, id: string, name: string, details: string, token: string, requested: ApprovalMode) => {
  const win = sender(event)
  const task = runs.get(id)
  if (!task || !['web_search', 'web_fetch'].includes(name)) return false
  const live = await desktopPolicy(token, task.controller.signal)
  task.controller.signal.throwIfAborted()
  const reason = webApprovalReason(restrictMode(requested, live.agent?.permissionCeiling), task.localData, name)
  return !reason || requestApproval(win, task, { name, reason, details, paths: [] })
})

ipcMain.handle('agent:tool', async (event, id: string, name: NativeName, args: Args, token: string, requested: ApprovalMode) => {
  const win = sender(event)
  const current = runs.get(id)
  if (!current) throw new Error('任务已失效')
  const { roots, access } = current.space
  const signal = current.controller.signal
  const kind = permission(name, access)
  if (kind === 'deny') throw new Error('工作空间策略禁止该操作')
  async function checkPolicy(stdio = false, writing = false) {
    const live = await desktopPolicy(token, signal)
    signal.throwIfAborted()
    if (kind === 'plugin' && (live.account !== current?.account || !live.allowed.includes('mcp_list')
        || !live.allowed.includes('mcp_call') || stdio && !live.allowed.includes('run_command')))
      throw new Error('账号或插件权限已变更')
    if (writing && !live.allowed.includes('write_file')) throw new Error('管理员已停用文件写入')
    if (!live.allowed.includes(name)) throw new Error('管理员已停用该工具')
    return restrictMode(requested, live.agent?.permissionCeiling)
  }
  async function withOutputs(current: AgentRun, result:string, paths:string[]) {
    const downloads = []
    for (const file of paths) {
      if (current.space.id === 'default' && isScratch(roots[0]!, file)) continue
      const output = await registerOutput(file, current.account, current.files,
        current.temporary ? roots[0] : undefined).catch(() => undefined)
      if (output) downloads.push(output)
    }
    if (name === 'mcp_call' && downloads.length) {
      result = JSON.stringify({files:downloads.map(file=>file.name), result})
    }
    if (name === 'run_command' && downloads.length) {
      result = JSON.stringify({ ...JSON.parse(result), files: downloads.map(file => file.name) })
    }
    if (downloads.length && current.history) {
      try {
        await persistOutputs(directory(current.account, api.href), current.history, current.space, current.account, current.files)
      } catch {
        // Losing metadata must not cause a retry of an already executed write.
        return { result, downloads, historyError: true }
      }
    }
    return downloads.length ? { result, downloads } : result
  }
  if (kind === 'plugin') {
    if (!current.plugin) throw new Error('本次任务未启用插件')
    current.localData = true
    const images: PluginImage[] = []
    const paths: string[] = []
    const result = await current.plugin(name,args,checkPolicy,request => requestApproval(win,current,request),
      oauthBroker(api,token), {images,paths})
    if (images.length) {
      const mode = await checkPolicy(false,true)
      const reason = approvalReason(mode,'write_file',false)
      if (reason) {
        const approved = await requestApproval(win,current,{name:'write_file', reason:'将插件返回的图片保存到工作目录并在回复中预览。',
          paths:images.map(image => path.join(roots[0]!, image.name)), details:images.map(image => image.name).join('\n')})
        if (!approved) return '用户拒绝了本次操作'
        await checkPolicy(false,true)
      }
      paths.push(...await saveImages(roots[0]!,images,signal))
    }
    return paths.length ? withOutputs(current,result,paths) : result
  }
  const mode = await checkPolicy()
  if (kind === 'free') return runNative(roots[0]!, name, args, signal, officeScript)
  const scoped = scopeAction(roots, name, args)
  const command = kind === 'command' ? await prepareCommand(args, officeScript) : undefined
  signal.throwIfAborted()
  const execute = async () => {
    current.localData = true
    const monitor = command && !scoped.external ? await commandOutputs(roots, scoped.paths[0]!, args.outputs) : undefined
    const writer = kind === 'write' ? trackWriter(path.dirname(scoped.paths.at(-1)!)) : undefined
    try {
      let result = await runNative(scoped.root, name, scoped.args, signal, officeScript, scoped.outputRoot, command)
      const paths = kind === 'write' && name !== 'make_directory' ? [scoped.paths.at(-1)!]
        : monitor && result.startsWith('{') && JSON.parse(result).exit === 0 ? await monitor.collect() : []
      return await withOutputs(current, result, paths)
    } finally {
      monitor?.close()
      writer?.close()
    }
  }
  const details = JSON.stringify(command ?? args, null, 2)
  if ((kind === 'command' && details.length > 1500) || /[\u202a-\u202e\u2066-\u2069]/.test(details))
    throw new Error('命令过长或参数含有方向控制符')
  const reason = approvalReason(mode, name, scoped.external, command?.elevated)
  if (reason) {
    const approved = await requestApproval(win, current, {
      name, reason, details, paths: scoped.paths, elevated: command?.elevated, external: scoped.external,
    })
    if (signal.aborted) return '已停止生成'
    if (!approved) return '用户拒绝了本次操作'
    await checkPolicy()
  }
  return execute()
})

ipcMain.handle('window:theme', (event, dark: boolean, preview: boolean, source: string) =>
  setCaptionTheme(sender(event), dark === true, preview === true,
    source === 'dark' || source === 'light' ? source : 'system'))

ipcMain.handle('window:control', (event, action: string) => {
  const win = sender(event)
  switch (action) {
    case 'minimize': return win.minimize()
    case 'maximize': return win.isMaximized() ? win.unmaximize() : win.maximize()
    case 'close': return win.close()
    default: throw new Error('未知窗口操作')
  }
})

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    ...windowStyle(),
    icon: path.join(__dirname, '../dist/logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  setupWindowStyle(mainWindow)
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl)
  } else {
    void mainWindow.loadFile(entry)
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!trusted(url)) {
      event.preventDefault()
      openExternal(url)
    }
  })

  mainWindow.webContents.on('will-redirect', (event, url) => {
    if (!trusted(url)) event.preventDefault()
  })
  mainWindow.webContents.on('did-start-navigation', (_event, _url, inPlace, main) => {
    if (main && !inPlace) stopAll()
  })
  mainWindow.on('closed', () => {
    stopAll()
    mainWindow = null
  })
}

app.setAppUserModelId('com.cognia.desktop')

app.whenReady().then(() => {
  // Only the application's main frame can use the configured cross-origin API.
  // A packaged file:// renderer sends Origin: null, which Spring rejects by default.
  const filter = { urls: [api.protocol + '//' + api.hostname + '/*'] }
  function isApi(url: string, frame?: Electron.WebFrameMain | null) {
    const target = URL.parse(url)
    if (target?.origin !== api.origin || !target.pathname.startsWith(api.pathname.replace(/\/$/, '') + '/')) return false
    return !!frame && frame === mainWindow?.webContents.mainFrame && trusted(frame.url)
  }
  const web = session.defaultSession.webRequest
  web.onBeforeSendHeaders(filter, (details, callback) => {
    const headers = details.requestHeaders
    if (isApi(details.url, details.frame)) {
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === 'origin') delete headers[key]
      }
    }
    callback({ requestHeaders: headers })
  })
  web.onHeadersReceived(filter, (details, callback) => {
    if (!isApi(details.url, details.frame)) return callback({})
    const headers = { ...details.responseHeaders }
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase().startsWith('access-control-allow-')) delete headers[key]
    }
    headers['Access-Control-Allow-Origin'] = [devServerUrl ? new URL(devServerUrl).origin : 'null']
    headers['Access-Control-Allow-Headers'] = ['Authorization, Content-Type, Accept, Cache-Control, X-Requested-With']
    headers['Access-Control-Allow-Methods'] = ['GET, POST, PUT, PATCH, DELETE, OPTIONS']
    callback({ responseHeaders: headers })
  })

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
