// Run with pnpm exec electron tests/ai-elements.cjs after a default desktop build.
// All requests, model replies and local paths are isolated from the user's profile.
const { app, dialog, session, shell } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: pause } = require('node:timers/promises')

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cognia-elements-')))
for (const key of ['home', 'userData', 'temp']) app.setPath(key, home)
delete process.env.VITE_DEV_SERVER_URL
const skillDir = path.join(home, '.cognia', 'skills', 'review')
fs.mkdirSync(skillDir, { recursive: true })
fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: 校对助手\n---\nCheck facts.')
const result = path.join(home, 'saved.md')
const turns = []
let webCalls = 0
let invalidPlans = 0
let openedFile, revealedFile
// A private XDG registry exercises the real gio launcher without opening a user's apps.
const fileTest = process.argv.includes('--outputs-only') || process.argv.includes('--workspace-file')
const launchLog = path.join(home, 'opened')
if (fileTest && process.platform === 'linux') {
  process.env.XDG_CONFIG_HOME = home
  process.env.XDG_DATA_HOME = home
  const applications = path.join(home, 'applications')
  fs.mkdirSync(applications)
  const icon = path.join(home, 'test.svg')
  fs.writeFileSync(icon, '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="10"/></svg>')
  for (const name of ['First','Second']) {
    const entry = path.join(applications, name + '.desktop')
    const script = path.join(home, name)
    fs.writeFileSync(script, `#!/bin/sh\necho "${name}:$1" >> "${launchLog}"\n`, { mode: 0o700 })
    fs.writeFileSync(entry, `[Desktop Entry]\nType=Application\nName=${name}\nIcon=${icon}\nExec="${script}" %f\n`)
  }
  const mime = ['text/csv', 'text/markdown', 'text/plain']
  fs.writeFileSync(path.join(home, 'mimeapps.list'), '[Default Applications]\n'
    + mime.map(m=>m+'=First.desktop;').join('\n') + '\n[Added Associations]\n'
    + mime.map(m=>m+'=First.desktop;Second.desktop;').join('\n'))
}
async function expectLaunch(count, name = 'First') {
  for (let i = 0; i < 60; i++) {
    if (process.platform !== 'linux') {
      if (openedFile) return
    } else if (fs.existsSync(launchLog)) {
      const lines = fs.readFileSync(launchLog, 'utf8').trim().split('\n')
      if (lines.length >= count) {
        assert.equal(lines.length, count)
        assert(lines.at(-1).startsWith(name + ':'))
        openedFile = lines.at(-1).slice(name.length + 1)
        return
      }
    }
    await pause(50)
  }
  throw Error('Application did not receive the document')
}
let outputRound = 0
let permissionRound = 0
let resumePermissionTest
// Intercept OS launchers so the suite never opens a real credential dialog.
const elevationCalls = []
const childProcess = require('node:child_process')
const originalExec = childProcess.execFile
childProcess.execFile = function (file, args, options, callback) {
  const launcher = path.basename(file).toLowerCase()
  const codes = { pkexec: 126, osascript: 1, 'powershell.exe': 1223 }
  if (!Object.hasOwn(codes, launcher)) return originalExec.apply(this, arguments)
  elevationCalls.push({ launcher, args, options })
  queueMicrotask(() => callback({ code: codes[launcher] }, '', 'Cancelled (-128)'))
  return {}
}
// Preserve execFile's { stdout, stderr } contract for desktop app discovery.
childProcess.execFile[require('node:util').promisify.custom] = (file, args, options) =>
  new Promise((resolve, reject) => childProcess.execFile(file, args, options, (err, stdout, stderr) =>
    err ? reject(err) : resolve({stdout, stderr})))
require('node:module').syncBuiltinESMExports()
const created = []
const conversations = Array.from({ length: 5 }, (_, i) => ({ id: 'history-' + i, title: '历史 ' + i, workspaceId: 'default', modelId: 1 }))
let expandedRequests = 0
let settings = { maxResults: 5 }
const record = { traceId: 'test-trace', question: '历史记录测试', durationMs: 240, status: 'SUCCESS' }
const draft = { id: 'workspace-test', title: '新对话', workspaceId: 'default', messages: [], channelIds: [] }
const account = { id: '77', username: 'tester', permissions: ['chat:use', 'chat:read'], roles: [{ code: 'ADMIN' }], teams: [], channels: [] }
const endpoints = {
  '/auth/me': account,
  '/skills': [{ id: '17', name: '排版规范', ownerSlug: 'team', enabled: true, description: '复核格式' }],
  '/profiles/me': {
    ...account,
    channels: ['产品手册', '设计文档', '待索引', '开发指南', '财务', '运营', '市场', '周报', '项目计划', '测试记录',
      ...Array.from({ length: 20 }, (_, i) => '归档资料 ' + (i + 1))]
      .map((name, i) => ({ id: String(i + 1), name, slug: 'channel-' + i })),
    teams: [{ id: '16', name: '研发团队', slug: 'engineering' }],
  },
  '/channels/owner/TEAM/16': [{ id: '31', name: '技术规范', slug: 'standards' }],
  '/discover/subscriptions': [{ id: '32', name: '开源动态', ownerSlug: 'community', slug: 'news' }],
  '/channels/embedding-readiness': { '3': false },
  '/settings/public': { siteName: 'Cognia', defaultLanguage: 'zhCn' },
  '/admin/debug/settings': { enabled: true, hardcodedUsername: 'tester' },
  '/admin/traces': { records: [record], total: 1 },
  '/admin/traces/test-trace': { ...record, trace: {
    startedAt: '2026-01-01 09:30:00',
    stages: [{ name: 'llm.round0', startMs: 20, durationMs: 140, status: 'SUCCESS' }],
    tools: { calls: [{ name: 'web_search', arguments: '{}', output: 'search result', round: 0, durationMs: 80 }] },
  } },
  '/chat/models': [
    { id: 1, provider: 'Local', name: 'Test', supportsVision: true, thinking: true,
      reasoningEffort: 'high', reasoningLevels: ['low', 'medium', 'high', 'xhigh', 'max', 'custom'] },
    { id: 2, provider: 'Remote', name: 'Plain', thinking: false },
  ],
  '/chat/capabilities': { webSearchAvailable: true, allowUserWebSearch: true },
  '/chat/attachments': { name: 'note.txt', kind: 'TEXT', text: 'Sample' },
  '/chat/tools/desktop': { allowed: ['write_file', 'run_command', 'read_file', 'edit_file'], plan: '', answer: '', agent: { permissionCeiling: 'full', maxOutputTokens: 3072 } },
  '/chat/conversations/workspace-test': draft,
  '/chat/tools': [{ function: { name: 'web_search', description: 'Search', parameters: {} } }],
}

const previewTest = process.argv.includes('--image-zoom')
const memoryTest = process.argv.includes('--memory')
const mailLogoTest = process.argv.includes('--mail-logo')
const communityTest = process.argv.includes('--community') || mailLogoTest
if (communityTest) {
  account.permissions.push('console:access','settings:read','settings:update')
  endpoints['/chat/tools/desktop'].account = account.id
  endpoints['/chat/tools/desktop'].allowed.push('mcp_list','mcp_call')
  endpoints['/profiles/owner/tester'] = { ...account, type: 'USER', links: [], badges: [], pinnedChannels: [], canEdit: true }
  endpoints['/profiles/owner/tester/contributions'] = null
  endpoints['/profiles/owner/engineering'] = { id:'16', type:'TEAM', username:'engineering' }
  endpoints['/teams/16'] = { id:'16', slug:'engineering', name:'研发团队', joinRequestsEnabled:true,
    members:[], memberCount:0, links:[], channels:[], defaultMemberRole:'EDITOR' }
  endpoints['/teams/16/requests'] = []
  Object.assign(endpoints['/skills'][0],{instructions:'校对页码', ownerType:'USER', ownerId:'77', canEdit:true, member:true})
  endpoints['/settings'] = {}
  endpoints['/settings/mail-templates'] = [{code:'TEAM_JOIN_REQUEST', name:'团队加入申请', subject:'申请通知', description:'提醒', content:'<p>团队</p>', placeholders:['teamName','siteLogo']}]
  endpoints['/settings/mail-templates/TEAM_JOIN_REQUEST/preview'] = { subject:'预览通知', html:'<p>团队</p>' }
}
const memoryState = { enabled:false, items:[] }
let memoryRound = 0
const memoryCalls = []
const memoryNames = ['memory_search','memory_append','memory_edit']
const mermaidSource = 'erDiagram\n    EMPLOYEE ||--o{ SALARY : earns\n    EMPLOYEE {\n        INT emp_no PK "编号"\n    }'
if (previewTest) {
  endpoints['/chat/conversations/history-0'] = { ...conversations[0], channelIds:[],messages:[
    {id:'1',role:'user',content:'看图',attachments:[{type:'IMAGE',name:'test.png',url:'/api/v1/preview-test.png'}]},
    {id:'2',role:'assistant',content:['![示例](/api/v1/preview-test.png)','','```mermaid',mermaidSource,'```'].join('\n')}
  ]}
}
const retryDiagramTest = process.argv.includes('--retry-diagram')
const diagramTest = process.argv.includes('--export-diagrams') || retryDiagramTest
if (retryDiagramTest) {
  draft.title = '数据库关系图'
  draft.messages = [
    {id:'1',role:'user',content:'画一张 ER 图'},
    {id:'2',role:'assistant',content:'```mermaid\nerDiagram\n    EMPLOYEE ||--o{ SALARY : earns\n```'},
    {id:'3',role:'user',content:'我要插入 Word，请生成图片'},
    {id:'4',role:'assistant',content:'未能生成图片'},
    {id:'5',role:'user',content:'改用 draw.io 创建'},
    {id:'6',role:'assistant',content:'规划任务时出错。模型请求了未开放的工具或参数无效'},
  ]
  conversations.unshift(draft)
}
const imageTest = process.argv.includes('--plugin-image') || diagramTest
let pluginId, imageContext
if (imageTest) {
  const systemIcon = app.getFileIcon.bind(app)
  app.getFileIcon = async (file, options) => {
    const icon = await systemIcon(file, options)
    if (file.endsWith('.png') && file.startsWith(home)) checks.documentIcon = icon.toDataURL()
    return icon
  }
  const policy = endpoints['/chat/tools/desktop']
  policy.account = account.id
  policy.allowed.push('mcp_list','mcp_call')
  const png = fs.readFileSync(path.join(__dirname,'../src/assets/plugins/drive.png')).toString('base64')
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="12"><rect width="24" height="12"/></svg>').toString('base64')
  globalThis.fetch = async (input,init={}) => {
    assert.equal(new URL(input).hostname,diagramTest ? 'mcp.draw.io' : 'images.example')
    if (init.method!=='POST') return new Response(null,{status:405})
    const {id,method,params}=JSON.parse(init.body)
    if (id===undefined) return new Response(null,{status:202})
    const result = method==='initialize' ? {protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'test',version:'1'}}
      : method==='tools/list' ? {tools:[{name:'render',inputSchema:{type:'object'}}]}
      : {structuredContent:{mirror:'data:image/png;base64,'+png},content:[{type:'image',mimeType:'image/png',data:png},
        {type:'resource',resource:{uri:'file:///outside/sample.svg',mimeType:'image/svg+xml',blob:svg}}]}
    return Response.json({jsonrpc:'2.0',id,result})
  }
}

const noticeTest = process.argv.includes('--task-notices')
const finishJob = new Map()
const activityTest = process.argv.includes('--workspace-activity')
const multiTest = activityTest || noticeTest || process.argv.includes('--parallel-tasks')
const rounds = new Map()
let folder, releaseFirst
const liveTest = process.argv.includes('--live-task')
const alerts = []
let releasePlan, resumePlan
let liveCalls = 0
if (liveTest || multiTest) {
  const { Notification } = require('electron')
  Notification.isSupported = () => true
  Notification.prototype.show = function () { alerts.push(this) }
  Notification.prototype.close = function () { this.closedByTest = true }
  endpoints['/chat/conversations/history-0'] = { ...conversations[0], messages: [], channelIds: [] }
}
const adminTest = process.argv.includes('--plugin-ingestion')
if (adminTest) {
  endpoints['/admin/oauth/providers']=[{code:'GITHUB',name:'GitHub',enabled:true,clientId:'test',clientSecretConfigured:true,redirectUri:'https://app.example/oauth/callback?provider=GITHUB'}]
  endpoints['/admin/oauth/plugins']=['github','drive','onedrive'].map(provider=>({provider,enabled:false,reuseLogin:false,defaultScope:'read:user'}))
  endpoints['/admin/ingestion/settings']={}
  endpoints['/admin/ingestion/metrics']={}
}
const featureTest = process.argv.includes('--desktop-settings')
const checks = { notifications: 0, requests: [], revoked: [], prompts: [] }
if (featureTest) {
  const { Notification } = require('electron')
  Notification.isSupported = () => true
  Notification.prototype.show = () => { checks.notifications++ }
  account.autoWebSearch = true
  conversations[0].title = '一条很长的对话标题'.repeat(8)
  conversations[0].favorited = true
  endpoints['/chat/conversations/history-0'] = { ...conversations[0], messages: [], channelIds: [] }
  endpoints['/auth/devices'] = [1, 2, 3].map(id => ({ id: String(id), current: id === 1, name: '设备' + id, ip: '127.0.0.' + id, loginTime: 1770000000000, lastActiveTime: 1771000000000 }))
  endpoints['/admin/prompts/settings'] = { systemPrompt: 'system', templates: { 'agent.runtime': 'bundled' } }
  endpoints['/admin/prompts/defaults'] = endpoints['/admin/prompts/settings']
}
app.whenReady().then(() => {
  dialog.showMessageBox = async () => assert.fail('native approvals are disabled')
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder ?? home] })
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: result })
  for (const protocol of ['http', 'https']) session.defaultSession.protocol.handle(protocol, async request => {
    const url = new URL(request.url)
    const name = url.pathname.replace('/api/v1', '')
    if (url.origin !== 'http://localhost:8080') return new Response('', { status: 403 })
    if (previewTest && name === '/preview-test.png')
      return new Response(fs.readFileSync(path.join(__dirname,'../src/assets/plugins/drive.png')),{headers:{'Content-Type':'image/png'}})
    if (request.method === 'OPTIONS') return new Response('')
    if (communityTest && name.startsWith('/teams/16/requests') && request.method !== 'GET') {
      const rows = endpoints['/teams/16/requests']
      if (name.endsWith('/requests')) rows.push({ id:'11', username:'tester', reason:(await request.json()).reason })
      else rows.splice(0)
      return Response.json({code:0,data:null})
    }
    if (communityTest && name.endsWith('/contributions')) return Response.json({code:0,data:null})
    if (memoryTest && name.startsWith('/chat/memory')) {
      if (name === '/chat/memory/execute') {
        const action = await request.json()
        assert.equal(action.ticket,'t'+memoryRound)
        assert.equal(action.userMessageId,'101')
        assert(!action.arguments)
        memoryCalls.push(action.tool)
        return Response.json({code:0,data:action.tool==='memory_search'?'private-memory-result':'已保存'})
      }
      if (request.method === 'DELETE') memoryState.items = []
      if (request.method === 'POST' || request.method === 'PUT') {
        const data = await request.json()
        if (name === '/chat/memory') memoryState.enabled = data.enabled
        else memoryState.items = [{...data,id:'7',version:1}]
      }
      return Response.json({code:0,data:memoryState})
    }
    if (adminTest && name==='/admin/oauth/plugins/github') {
      checks.oauth=await request.json()
      return Response.json({code:0,data:{...checks.oauth,provider:'github',ready:true}})
    }
    if (adminTest && name.startsWith('/admin/ingestion/jobs')) {
      const page=Number(url.searchParams.get('page') || 2)
      const job={id:'9',documentId:'3191938132387452231',documentName:'文档 '+page+'.pdf',channelName:'知识库',
        step:'PARSE',status:'DEAD',attempts:3,maxAttempts:3,createdAt:'2026-12-28 10:00:15',elapsedMs:37500,canRequeue:true}
      const detail={job:{...job,errorMessage:'测试错误详情'+'x'.repeat(180)},fileSize:79001,documentStatus:'FAILED',version:1,contentType:'application/pdf',chunks:8,embeddedChunks:4,visuals:2}
      return Response.json({code:0,data:name.endsWith('/9')?detail:{records:[job],page,total:21,pages:2,size:20}})
    }
    if (featureTest && name.startsWith('/auth/devices/')) {
      const id = name.split('/').pop()
      checks.revoked.push(id)
      endpoints['/auth/devices'] = endpoints['/auth/devices'].filter(d => d.current || (id !== 'others' && d.id !== id))
      return new Response(null, { status: 204 })
    }
    if (featureTest && name === '/admin/prompts/settings' && request.method === 'PUT') {
      const patch = await request.json()
      checks.prompts.push(patch)
      Object.assign(endpoints[name], patch)
    }
    // Let the user start typing before the initial chat settings arrive.
    if (name === '/chat/capabilities') await pause(320)
    if (name === '/chat/turns') {
      const payload = await request.json()
      const workspaceId = payload.workspaceId
      const question = payload.messages.at(-1)
      created.push(workspaceId)
      if(retryDiagramTest) {
        assert.equal(payload.conversationId,draft.id)
        assert.equal(question.content,'重试')
        outputRound=0
        draft.messages.push({...question,id:String(draft.messages.length+1)})
        return Response.json({code:0,data:{conversationId:draft.id,userMessageId:draft.messages.at(-1).id}})
      }
      const id = multiTest ? 'parallel-' + question.content : question.content === '断流检查' ? 'failed-test'
        : question.content === '规划回退检查' ? 'fallback-test'
        : workspaceId === 'default' ? draft.id : 'custom-test'
      const item = { ...draft, title: question.content, workspaceId, id, messages: [question] }
      conversations.unshift(item)
      endpoints['/chat/conversations/' + id] = item
      const memoryTools = memoryTest ? memoryNames.map(name=>({function:{name,description:name,parameters:{}}})) : undefined
      return Response.json({ code: 0, data: { conversationId: id, userMessageId: '101', memoryTools } })
    }
    if (name.endsWith('/interrupt')) {
      const { content, execution } = await request.json()
      endpoints[name.slice(0, -10)].messages.push({ role: 'assistant', content, metrics: { execution } })
      return Response.json({ code: 0, data: '102' })
    }
    if (process.argv.includes('--workspace-only')) {
      if (name === '/favorites/conversations/history-0') conversations[0].favorited = request.method === 'PUT'
      if (name === '/chat/conversations/history-0/pin') conversations[0].pinned = (await request.json()).pinned
      if (name === '/chat/conversations/history-0/archive') conversations[0].archived = (await request.json()).archived
      if (name === '/chat/conversations') {
        const archived = url.searchParams.get('archived') === 'true'
        return Response.json({ code: 0, data: conversations.filter(c => !!c.archived === archived) })
      }
    }
    if (name === '/chat/workspaces/preview') {
      const data = [...new Set(conversations.map(c => c.workspaceId))].flatMap(id => {
        const project = conversations.filter(c => !c.archived && c.workspaceId === id)
        return project.slice(0, 3).map(c => ({...c, more: project.length > 3}))
      })
      return Response.json({ code: 0, data })
    }
    if (name === '/chat/conversations') {
      const id = url.searchParams.get('workspaceId')
      if (id) expandedRequests++
      return Response.json({ code: 0, data: conversations.filter(c => !id || c.workspaceId === id) })
    }
    if (name === '/admin/tools/settings') {
      if (request.method === 'PUT') settings = await request.json()
      return Response.json({ code: 0, data: settings })
    }
    if (multiTest && !noticeTest && name === '/chat/tools' && !releaseFirst) {
      // Let another conversation select a different workspace before A starts locally.
      await new Promise(resolve => { releaseFirst = resolve })
    }
    if (name === '/chat/tools/web_search') webCalls++
    if (name !== '/chat/stream') return Response.json({ code: 0, data: endpoints[name] ?? [] })
    const payload = await request.json()
    if (memoryTest) {
      assert(payload.conversationId)
      if (payload.jsonOutput) assert(payload.supplementalContext.includes('memory_append'))
      if (memoryRound === 1) assert(payload.supplementalContext.includes('private-memory-result'))
      const tool = memoryNames[memoryRound++] ?? 'finish'
      const delta = payload.jsonOutput ? JSON.stringify({tool,arguments:{content:'private-memory-input'}}) : '已完成记忆测试'
      if (!payload.jsonOutput) assert(!JSON.stringify(payload.execution).includes('private-memory-'))
      return new Response([{type:'text',delta},{type:'done',memoryTicket:'t'+memoryRound}]
        .map(data=>'data:'+JSON.stringify(data)+'\n\n').join(''))
    }
    if (multiTest) {
      const job = payload.messages.at(-1).content.slice(0, 1)
      const n = (rounds.get(job) ?? 0) + 1
      if (payload.jsonOutput) rounds.set(job, n)
      const delta = payload.jsonOutput
        ? JSON.stringify(n <= 2 ? { tool: 'write_file', arguments: { path: job + n + '.txt', content: job + n } } : { tool: 'finish' })
        : job + '已完成'
      if ((noticeTest || activityTest) && !payload.jsonOutput) {
        await new Promise(resolve => finishJob.set(job, resolve))
        if (!payload.temporary) endpoints['/chat/conversations/' + payload.conversationId].messages.push({ role: 'assistant', content: delta })
      }
      return new Response([{ type: 'text', delta }, { type: 'done' }]
        .map(data => 'data:' + JSON.stringify(data) + '\n\n').join(''))
    }
    if (liveTest) {
      if (payload.jsonOutput) {
        if (++liveCalls === 1) await new Promise(resolve => { releasePlan = resolve })
        if (liveCalls === 2) await new Promise(resolve => { resumePlan = resolve })
      }
      const delta = !payload.jsonOutput ? '后台任务完成' : liveCalls === 2 ? '{"tool":"finish"}'
        : JSON.stringify({ tool: 'write_file', arguments: { path: 'approve.txt', content: 'ok' } })
      return new Response([{ type: 'text', delta }, { type: 'done' }]
        .map(data => 'data:' + JSON.stringify(data) + '\n\n').join(''))
    }
    if (featureTest) {
      checks.requests.push(payload)
      const delta = payload.jsonOutput ? '{"tool":"finish","arguments":{}}' : '临时任务完成'
      return new Response([{ type: 'text', delta }, { type: 'done' }]
        .map(data => 'data:' + JSON.stringify(data) + '\n\n').join(''))
    }
    if (imageTest) {
      const actions = retryDiagramTest ? [
        {tool:'mcp_list',arguments:{plugin:'drawio',tool:'export_png'}},
        {tool:'mcp_call',arguments:{plugin:'drawio',tool:'export_png',arguments:{previous:true}}},
        {tool:'finish'}
      ] : diagramTest ? [
        {tool:'mcp_list',arguments:{plugin:'drawio',query:'export png image'}},
        {tool:'unlisted_diagram_tool'},
        {tool:'mcp_call',arguments:{plugin:'drawio',tool:'export_png',arguments:{source:'<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="员工" vertex="1" parent="1"><mxGeometry x="20" y="20" width="150" height="70" as="geometry"/></mxCell></root></mxGraphModel>'}}},
        {tool:'mcp_list',arguments:{plugin:'mermaid',tool:'export_png'}},
        {tool:'mermaid.export_png',arguments:{source:'erDiagram\n EMPLOYEE ||--o{ SALARY : earns'}},
        {tool:'finish'},
      ] : [{tool:'mcp_list',arguments:{plugin:pluginId}},
        {tool:'mcp_call',arguments:{plugin:pluginId,tool:'render',arguments:{}}},{tool:'finish'}]
      let delta
      if (payload.temporary) {
        if (retryDiagramTest && outputRound<2) {
          assert.match(payload.supplementalContext,/retrying a PNG export of an existing diagram using drawio/)
          assert.equal(payload.messages.at(-1).content,'重试')
        }
        if (retryDiagramTest) assert(outputRound<2, 'Do not start another planning round for an already saved image')
        delta = JSON.stringify(actions[outputRound++])
      }
      else {
        imageContext = payload.supplementalContext
        const files = JSON.parse(imageContext.trim().split('\n').at(-1))
        delta = files.map((file,i) => '![预览'+i+']('+file+')').join('\n\n') + '\n\n![无权预览](file:///outside/sample.svg)'
        endpoints['/chat/conversations/'+draft.id].messages.push({id:'102',role:'assistant',content:delta,metrics:{execution:payload.execution}})
      }
      return new Response([{type:'text',delta},{type:'done'}].map(data=>'data:'+JSON.stringify(data)+'\n\n').join(''))
    }
    if (payload.messages.at(-1).content === '文件卡片恢复测试') {
      const item = endpoints['/chat/conversations/custom-test']
      const delta = payload.temporary ? JSON.stringify(outputRound++
        ? { tool: 'finish' } : { tool: 'write_file', arguments: { path: '验收报告.md', content: '# Test' } })
        : '文件已保存'
      if (!payload.temporary)
        item.messages.push({ id: '102', role: 'assistant', content: delta, metrics: { execution: payload.execution } })
      return new Response([{ type: 'text', delta }, { type: 'done' }]
        .map(data => 'data:' + JSON.stringify(data) + '\n\n').join(''))
    }
    if (payload.messages.at(-1).content === '整理采购清单并生成交付文件') {
      const actions = [
        { tool: 'write_file', title: '整理采购清单的设备明细', plan: '我会整理设备明细，并生成两份交付文件。',
          arguments: { path: '设备清单.csv', content: '名称,数量\\n设备,8' } },
        { tool: 'write_file', title: '生成设备清单和交付说明',
          arguments: { path: '交付说明.md', content: '# 交付说明' } },
        { tool: 'finish' },
      ]
      const delta = payload.temporary ? JSON.stringify(actions[outputRound++]) : '已整理 8 项设备，清单与交付说明见下方。'
      return new Response([{ type: 'text', delta }, { type: 'done' }]
        .map(data => 'data:' + JSON.stringify(data) + '\n\n').join(''))
    }
    if (payload.messages.at(-1).content === '任务中切换权限') {
      const n = ++permissionRound
      if (n === 3) await new Promise(resolve => { resumePermissionTest = resolve })
      const delta = payload.temporary
        ? JSON.stringify({ tool: 'write_file', arguments: { path: 'check-' + n + '.txt', content: 'ok' } })
        : '权限切换检查结束'
      return new Response([{ type: 'text', delta }, { type: 'done' }]
        .map(data => 'data:' + JSON.stringify(data) + '\n\n').join(''))
    }
    if (payload.messages.at(-1).content === '规划回退检查') {
      if (payload.temporary) invalidPlans++
      const delta = payload.temporary ? '我先考虑一下。' : '根据现有信息完成回答'
      return new Response([{ type: 'text', delta }, { type: 'done' }]
        .map(data => 'data:' + JSON.stringify(data) + '\n\n').join(''))
    }
    if (payload.messages.at(-1).content === '断流检查') {
      const events = payload.temporary ? [{ type: 'text', delta: '{"tool":"finish"}' }, { type: 'done' }]
        : [{ type: 'text', delta: '已生成的部分回答' }]
      return new Response(events.map(data => 'data:' + JSON.stringify(data) + '\n\n').join(''))
    }
    if (payload.messages.at(-1).content === '授权检查') {
      const delta = payload.temporary
        ? JSON.stringify({ tool: 'run_command', arguments: { program: 'whoami', args: [], elevated: true } })
        : '授权测试结束'
      const usage = { promptTokens: 600, completionTokens: 100, cacheHitTokens: 300, cacheMissTokens: 300,
        cacheKnown: true, llmRounds: 1, modelMs: 2000, ttftMs: 125, toolMs: 0, toolSteps: 0, planning: payload.planning }
      const context = { usedTokens: 600, maxTokens: 10000, compressionThreshold: 80, estimated: false }
      if (!payload.temporary) {
        endpoints['/chat/conversations/custom-test'].messages = [
          { id: 'm1', role: 'user', content: '授权检查' },
          { id: 'm2', role: 'assistant', content: delta, metrics: { usage, context, execution: payload.execution } },
        ]
      }
      return new Response([{ type: 'text', delta }, { type: 'context', ...context },
        { type: 'usage', ...usage }, { type: 'done' }].map(data =>
        'data:' + JSON.stringify(data) + '\n\n').join(''), { headers: { 'Content-Type': 'text/event-stream' } })
    }
    const i = turns.push(payload) - 1
    await pause(100)
    const events = [{ type: 'start' }]
    if (i === 0) events.push({ type: 'text', delta: '{"tool":"write_file","arguments":{"content":"bad' },
      { type: 'truncated' })
    else if (i === 1) events.push({ type: 'text', delta: JSON.stringify({
      plan: '我先整理材料，生成报告文件。', tool: 'write_file', arguments: { path: 'report.md', lines: ['result text'] },
    }) })
    else if (i === 2 || i === 3) events.push({ type: 'text', delta: JSON.stringify({
      plan: '逐步解说检查文件' + i, tool: 'read_file', arguments: { path: i === 2 ? 'missing.md' : 'report.md' },
    }) })
    else if (i === 4) events.push({ type: 'text', delta: JSON.stringify({
      milestone: '报告已写入并核对。', tool: 'web_search', arguments: { query: 'public example' },
    }) })
    else events.push(
      { type: 'context', usedTokens: 4500, maxTokens: 10000 },
      { type: 'reasoning', delta: 'Summary' },
      { type: 'citations', sources: [{ index: 1, kind: 'WEB', url: 'https://example.org', title: 'Source title' }] },
      { type: 'text', delta: 'Report [1]' },
    )
    events.push({ type: 'done' })
    return new Response(events.map(data => 'data:' + JSON.stringify(data) + '\n\n').join(''),
      { headers: { 'Content-Type': 'text/event-stream' } })
  })
})

async function check(win) {
  const evaluate = js => win.webContents.executeJavaScript(js)
  const until = async expression => {
    for (let i = 0; i < 120; i++) {
      if (await evaluate("Boolean(" + expression + ")")) return
      await pause(80)
    }
    console.error(await evaluate("JSON.stringify({ route: location.hash, footer: document.querySelector('[data-chat-metrics]')?.innerText, alerts: [...document.querySelectorAll('[data-sonner-toast]')].map(el=>el.innerText) })"))
    throw new Error('Timed out waiting for ' + expression)
  }
  const find = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
  const click = async expression => { await until(expression); await evaluate(expression + '.click()') }
  const button = label => '[...document.querySelectorAll("button")].find(el=>el.innerText.trim()===' + JSON.stringify(label) + ')'
  const editor = find('[data-composer-editor]')
  const insert = async value => {
    await win.webContents.insertText(value)
    await pause(75)
  }
  const write = async value => {
    await evaluate(editor + ".focus(); document.execCommand('selectAll')")
    await insert(value)
  }
  await until(find('[data-composer-editor][contenteditable=true]'))
  // Keep the isolated test window interactive even when the user's app has focus.
  win.webContents.debugger.attach()
  await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
  if (mailLogoTest) {
    await evaluate("location.hash='/console/mail'")
    await until(button('邮件模板'))
    await evaluate(button('邮件模板') + '.focus()')
    await click(button('编辑'))
    await click('[...document.querySelectorAll("[role=dialog] button")].find(b=>b.innerText.includes("站点 Logo"))')
    const html = await evaluate(find('#mail-content')+'.value')
    assert.match(html, /<img src="{{siteLogo}}" alt="{{siteName}}"/)
    console.log('Site logo placeholder insertion passed')
    return
  }
  if (process.argv.includes('--sidebar-options')) {
    await until(find('[data-conversation-id="history-0"]'))
    await pause(750)
    const hover = async (label, offset=0) => {
      const target = find('button[aria-label="' + label + '"]')
      await until(target)
      const pos = await evaluate('(() => {const r=' + target + '.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()')
      await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {type:'mouseMoved', x:pos.x+offset, y:pos.y})
    }
    for (const [left,right] of [['工作空间与权限','新建工作空间'],['查看归档','新建会话']]) {
      await hover(left, -45)
      await pause(100)
      for (const label of [left, right, left, right]) {
        await hover(label)
        await pause(620)
        const tips = await evaluate("[...document.querySelectorAll('[data-slot=tooltip-content]')].map(n=>n.innerText.split('\\n')[0])")
        assert.equal(await evaluate("document.querySelector('button:hover')?.ariaLabel"), label)
        assert.equal(tips.length,1)
        assert(tips[0].startsWith(label))
      }
    }
    await evaluate("location.hash='/settings'")
    for (const [label,option,key,expected] of [['外观','深色模式','theme','dark'],['语言','English','language','enUs']]) {
      await click(find('button[aria-label="' + label + '"]'))
      await click('[...document.querySelectorAll("[role=menuitem]")].find(el=>el.innerText.includes('+JSON.stringify(option)+'))')
      await until('JSON.parse(localStorage.app_config)?.'+key+'==='+JSON.stringify(expected))
      await pause(300)
    }
    console.log('Preferences and storage passed')
    return
  }
  if (communityTest) {
    const route = path => evaluate('location.hash=' + JSON.stringify(path))
    const has = text => 'document.body.innerText.includes(' + JSON.stringify(text) + ')'
    const escape = async () => {
      win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'})
      win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'})
      await pause(320)
    }
    await until(button('我的主页'))
    const history = find('[data-conversation-id="history-0"] a')
    await until(history)
    await evaluate(history + '.focus()')
    await until(find('[data-slot=tooltip-content]')+'?.innerText.includes("历史 0")')
    await click(button('我的主页'))
    await until(has('个人技能'))
    await click('[...document.querySelectorAll("section button")].find(b=>b.innerText.includes("排版规范"))')
    await until(has('校对页码'))
    await click(button('编辑'))
    await until(find('#skill-name'))
    await escape()
    console.log('Sidebar tooltip and skill details passed')
    await route('/engineering')
    await click(button('申请加入'))
    await click(button('提交申请'))
    await click(button('撤回申请'))
    await until(button('申请加入'))
    await route('/settings')
    await until(has('登录设备管理'))
    await until(has('任务完成提醒'))
    Object.assign(endpoints['/teams/16'],{isOwner:true,member:true})
    endpoints['/teams/16/requests'].push({id:'12',username:'alice',reason:'参与项目'})
    endpoints['/notifications'] = { records:[{id:12,type:'TEAM_JOIN_REQUEST',title:'新的团队加入申请',payload:{teamSlug:'engineering'}}] }
    await click(find('button[aria-label="通知"]'))
    await click('[...document.querySelectorAll("button")].find(b=>b.innerText.includes("新的团队加入申请"))')
    await until("location.hash.includes('/engineering?request=12')")
    await until(has('参与项目'))
    await click(button('通过'))
    await until(has('暂无待审核申请'))
    console.log('Team application, withdrawal and owner review passed')
    await route('/discover?tab=plugins')
    await until(find('nav[aria-label="内容类型"]')+'?.innerText.includes("技能")')
    await until(button('添加 MCP 服务器')+'?.disabled===false')
    await click(button('添加 MCP 服务器'))
    await until(find('#plugin-name'))
    await evaluate(`(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 128
      canvas.height = 64
      const blob = await new Promise(resolve => canvas.toBlob(resolve))
      const transfer = new DataTransfer()
      transfer.items.add(new File([blob], 'icon.png', {type:'image/png'}))
      const input = document.querySelector('[role=dialog] input[type=file]')
      input.files = transfer.files
      input.dispatchEvent(new Event('change'))
    })()`)
    await until(find('img[alt="插件图标"]')+'?.naturalWidth===96')
    await click(button('移除'))
    await until(button('上传图标'))
    await escape()
    console.log('Custom icon upload and removal passed')
    await route('/console/mail')
    await until(button('邮件模板'))
    await evaluate(button('邮件模板') + '.focus()')
    await click(button('团队通知'))
    await click(button('编辑'))
    await until(find('#mail-subject'))
    await click('[...document.querySelectorAll("[role=dialog] button")].find(b=>b.innerText.trim()==="预览")')
    await until(find('iframe[title="邮件预览"]'))
    console.log('Mail category, edit and preview passed')
    return
  }
  if (memoryTest) {
    await evaluate("location.hash='/settings'")
    await click(find('#memory-enabled'))
    await until(find('#memory-enabled')+'?.getAttribute("aria-checked")==="true"')
    await click('[...document.querySelectorAll("button")].find(b=>b.innerText.includes("管理我添加的记忆"))')
    await click(button('添加记忆'))
    const change = async value => {
      await until(find('#memory-text'))
      await evaluate(find('#memory-text')+'.focus(); document.execCommand("selectAll")')
      await insert(value)
      await click(button('保存记忆'))
      await until(find('[role=dialog]')+'?.innerText.includes('+JSON.stringify(value)+')')
      assert.equal(memoryState.items[0].content,value)
    }
    await change('请用中文回答')
    await click(find('[aria-label=编辑记忆]'))
    await change('回答时先给结论')
    await click(find('[aria-label=删除记忆]'))
    await click(button('确认删除'))
    await until(find('[role=dialog]')+'?.innerText.includes("还没有添加记忆")')
    assert.equal(memoryState.items.length,0)
    await evaluate("location.hash='/chat'")
    await until(editor)
    await write('记忆工具测试')
    await click(find('form [aria-label="发送"]'))
    await until("document.body.innerText.includes('已完成记忆测试')")
    assert.deepEqual(memoryCalls,memoryNames)
    assert(!await evaluate("document.body.innerText.includes('private-memory-')"))
    console.log('Memory toggle, manual CRUD and three ReAct tools with redacted history passed')
    return
  }
  if (process.argv.includes('--metrics-spacing')) {
    endpoints['/chat/conversations/history-0'] = { ...conversations[0], channelIds: [], messages: [
      { id: '1', role: 'user', content: '测试' },
      { id: '2', role: 'assistant', content: '完成', metrics: {
        usage: { promptTokens: 60000, completionTokens: 2100, cacheHitTokens: 52800, modelMs: 14700, toolSteps: 23 },
        context: { usedTokens: 6000, maxTokens: 200000 },
      } },
    ] }
    const measure = async visible => {
      await until(find(visible ? '[data-chat-metrics]:not([inert]) [aria-label="上下文用量"]' : '[data-chat-metrics][inert]'))
      await pause(300)
      const layout = await evaluate(`(() => {
        const bar = document.querySelector('[data-chat-metrics]')
        const form = document.querySelector('[data-composer-editor]').closest('form')
        return { visibility: getComputedStyle(bar).visibility, height: bar.offsetHeight,
          width: bar.clientWidth, overflow: bar.scrollWidth - bar.clientWidth,
          bottomGap: innerHeight - form.getBoundingClientRect().bottom }
      })()`)
      console.log('Composer layout', JSON.stringify(layout))
      assert.equal(layout.visibility, visible ? 'visible' : 'hidden')
      assert(layout.height > 0 && layout.overflow === 0)
      return [layout.height, layout.bottomGap]
    }
    const narrow = () => win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride',
      { width: 420, height: 860, deviceScaleFactor: 1, mobile: false })
    const restore = () => win.webContents.debugger.sendCommand('Emulation.clearDeviceMetricsOverride')
    const empty = await measure(false)
    await narrow()
    const emptyNarrow = await measure(false)
    await restore()
    await click(find('a[href*=history-0]'))
    assert.deepEqual(await measure(true), empty)
    await narrow()
    assert.deepEqual(await measure(true), emptyNarrow)
    await restore()
    await click(button('新建对话'))
    assert.deepEqual(await measure(false), empty)
    return
  }
  if (previewTest) {
    await evaluate(`Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      async write(items){
        if (items[0].types.includes('text/plain')) {
          window.testText = await (await items[0].getType('text/plain')).text()
          return
        }
        const blob=await items[0].getType('image/png')
        const bitmap=await createImageBitmap(blob)
        const canvas=document.createElement('canvas')
        canvas.width=bitmap.width
        canvas.height=bitmap.height
        const ctx=canvas.getContext('2d')
        ctx.drawImage(bitmap,0,0)
        const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data
        let ink=0
        for(let i=0;i<pixels.length;i+=4)if(pixels[i]!==pixels[0])ink++
        window.testPng={type:blob.type,w:bitmap.width,h:bitmap.height,ink}
      },
      async writeText(text){window.testText=text}
    }})`)
    await evaluate(`document.addEventListener('copy',e=>{e.preventDefault();window.testText=document.activeElement?.value||getSelection().toString()},true)`)
    await click(find('a[href*=history-0]'))
    const block = find('[data-mermaid]')
    const diagram = find('[data-mermaid] .mermaid-diagram')
    const area = find('[data-image-viewport]')
    const ratio = find('[data-image-zoom]')
    await until(diagram+'?.querySelector("img")?.naturalWidth>0')
    if (process.env.COGNIA_PREVIEW_CAPTURE) {
      await evaluate(block+'.scrollIntoView({block:"center"})')
      await pause(400)
      const rect = await evaluate(block+'.getBoundingClientRect().toJSON()')
      fs.writeFileSync('/tmp/cognia-preview-block.png',(await win.webContents.capturePage({x:Math.ceil(rect.x),y:Math.ceil(rect.y),width:Math.floor(rect.width),height:Math.floor(rect.height)})).toPNG())
    }
    const copy=find('[data-mermaid] [data-slot=code-block-copy-button]')
    await click(copy)
    await until('window.testPng')
    const png=await evaluate('window.testPng')
    assert(png.type==='image/png' && png.w>100 && png.h>100 && png.ink>500, JSON.stringify(png))
    const choose=async label=>{
      const tab='[...'+block+'.querySelectorAll("[role=tab]")].find(t=>t.innerText.trim()==='+JSON.stringify(label)+')'
      await evaluate(tab+'.dispatchEvent(new MouseEvent("mousedown",{button:0,bubbles:true,cancelable:true}))')
      await until(tab+'.getAttribute("aria-selected")==="true"')
    }
    await choose('源码')
    await until(block+'.innerText.includes("EMPLOYEE")')
    await click(copy)
    await until('window.testText')
    assert.equal((await evaluate('window.testText')).trim(),mermaidSource)
    await choose('预览')
    const input=params=>win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',params)
    for (const target of [diagram,find('img[alt="示例"]'),find('[aria-label="预览 test.png"]')]) {
      await click(target)
      await until(area+'?.querySelector("img")?.naturalWidth>0')
      await pause(340)
      assert.equal(await evaluate(ratio+'.innerText'),'100%')
      assert(await evaluate('Math.max('+area+'.querySelector("img").width,'+area+'.querySelector("img").height) > 300'))
      const center=await evaluate('(()=>{const b='+area+'.getBoundingClientRect();return {x:b.x+b.width*0.55,y:b.y+b.height*0.55}})()')
      for(let i=0;i<5;i++) await input({...center,type:'mouseWheel',deltaX:0,deltaY:-192})
      await pause(180)
      await until('parseInt('+ratio+'.innerText)>300')
      const transform = area+'.querySelector("img").style.transform'
      const before=await evaluate(transform)
      await input({...center,type:'mousePressed',button:'left',buttons:1,clickCount:1})
      await input({x:center.x-80,y:center.y-64,type:'mouseMoved',button:'left',buttons:1})
      await input({x:center.x-80,y:center.y-64,type:'mouseReleased',button:'left',buttons:0,clickCount:1})
      await pause(60)
      assert.notEqual(await evaluate(transform),before, 'pan '+target)
      await click(find('[aria-label="复位"]'))
      await until(ratio+'.innerText==="100%"')
      await click(find('[aria-label="放大"]'))
      await until(ratio+'.innerText==="125%"')
      await click(find('[data-slot=dialog-content] [data-slot=dialog-close]'))
      await until('!'+area)
    }
    console.log('Mermaid copy PNG and source, zoom/pan, reset and reopen for Mermaid, Markdown and attachment passed',png)
    return
  }
  if (imageTest) {
    if (diagramTest) {
      for (const id of ['drawio','mermaid'])
        await evaluate("window.electronAPI.plugins('77',{type:'save',input:{id:'"+id+"'}})")
    } else {
      const state = await evaluate("window.electronAPI.plugins('77',{type:'save',input:{name:'测试绘图',transport:'http',auth:'none',url:'https://images.example/mcp'}})")
      pluginId = state.plugins[0].id
    }
    if (retryDiagramTest) {
      const enter = async () => {
        await click(find('a[href*=workspace-test]'))
        await until("document.body.innerText.includes('改用 draw.io 创建')")
      }
      const retry = async () => {
        await write('重试')
        await evaluate(editor + ".closest('form').requestSubmit()")
        await until(button('仅允许本次'))
      }
      await enter()
      await retry()
      await click(find('[aria-label="停止生成"]'))
      await until("document.body.innerText.includes('已停止生成')")
      assert.equal(draft.messages.at(-1).content,'已停止生成')
      assert.equal(draft.messages.at(-1).metrics.execution.events.at(-1).status,'stopped')
      assert(!await evaluate(find('[data-output-file]')))
      await click(button('新建对话'))
      await until("!document.body.innerText.includes('改用 draw.io 创建')")
      await enter()
      await retry()
      await click(button('仅允许本次'))
      const preview = "document.querySelectorAll('[data-output-file]').length===1 && [...document.querySelectorAll('[data-chat-text] img')].some(img=>img.naturalWidth>200 && img.src.startsWith('data:image/png'))"
      await until(preview)
      assert.equal(outputRound,2)
      assert.match(imageContext,/drawio.*png/is)
      const calls=draft.messages.at(-1).metrics.execution.events.filter(e=>e.kind==='tool')
      assert.deepEqual(calls.map(c=>c.name),['mcp_list','mcp_call'])
      assert.equal(JSON.parse(calls[1].input).tool,'export_png')
      assert.equal(JSON.parse(calls[1].input).plugin,'drawio')
      assert.equal(calls[1].status,'done')
      await click(button('新建对话'))
      await until('!'+find('[data-output-file]'))
      await enter()
      await until(preview)
      console.log('Stopped at approval, restored history, retried with 重试, requested fresh approval, drawio.export_png, one preview and one card passed')
      return
    }
    await write('插件生成图片')
    await evaluate(editor + ".closest('form').requestSubmit()")
    for (let i=0; i<3; i++) {
      await until(button('仅允许本次') + ' || ' + find('[data-output-file]'))
      if (await evaluate(find('[data-output-file]'))) break
      await click(button('仅允许本次'))
      await pause(220)
    }
    const loaded = "document.querySelectorAll('[data-output-file]').length===2 && [...document.querySelectorAll('[data-chat-text] img')].filter(img=>img.naturalWidth>0 && img.src.startsWith('data:image/')).length===2"
    await until(loaded)
    await until("document.querySelector('[data-output-file]:has([data-default-app]) [data-document-icon]')?.naturalWidth>0")
    if (!diagramTest) assert.equal(await evaluate("document.querySelector('[data-output-file]:has([data-default-app]) [data-document-icon]').src"),checks.documentIcon)
    if (diagramTest) assert(await evaluate("[...document.querySelectorAll('[data-chat-text] img')].every(i=>i.src.startsWith('data:image/png') && i.naturalWidth>200)"))
    assert(!imageContext.includes(';base64,') && !imageContext.includes('iVBOR'))
    assert.equal(await evaluate("document.querySelectorAll('[data-chat-text] img').length"),2)
    await click(button('新建对话'))
    await until('!' + find('[data-output-file]'))
    await click(find('a[href*=workspace-test]'))
    await until(loaded)
    console.log(diagramTest ? 'Draw.io and Mermaid PNG export, invalid tool recovery, previews, cards and history passed' : 'MCP PNG + SVG, inline Markdown, two file cards, local path isolation and restored history passed')
    return
  }
  if (adminTest) {
    await write('请检查报告')
    await evaluate("getSelection().collapse(document.querySelector('[data-composer-editor]').firstChild,1)")
    await pause(120)
    await insert('/校对')
    const current = find('[data-slot=command-item][data-current=true]')
    await until(current + "?.innerText.includes('校对助手')")
    await click(current)
    await until(find('[data-inline-skill]'))
    const coords=await evaluate(`(()=>{
      const tag=document.querySelector('[data-inline-skill]')
      const range=new Range()
      range.selectNodeContents(tag.previousSibling)
      const text=range.getBoundingClientRect()
      const badge=tag.getBoundingClientRect()
      const middle=r=>r.y+r.height/2
      return {text:middle(text),badge:middle(badge),x:Math.floor(text.x)-4,y:Math.floor(text.y)-12}
    })()`)
    fs.writeFileSync('/tmp/cognia-admin-skill.png',(await win.webContents.capturePage({x:coords.x,y:coords.y,width:275,height:45})).toPNG())
    console.log('Badge centers',coords)
    await evaluate("location.hash='/console/system/plugin-oauth'")
    await until(button('配置'))
    await click(button('配置'))
    await click(find('#plugin-enabled'))
    await evaluate(button('复用第三方登录') + ".dispatchEvent(new MouseEvent('mousedown',{button:0,bubbles:true,cancelable:true}))")
    await until(find('#plugin-redirect'))
    assert(!await evaluate(find('#plugin-secret')))
    await click(button('保存'))
    await until('!' + find('[role=dialog]'))
    assert.equal(checks.oauth.reuseLogin,true)
    assert.equal(checks.oauth.enabled,true)
    assert.equal(checks.oauth.clientSecret,undefined)
    await evaluate("location.hash='/console/system/ingestion'")
    await until("document.body.innerText.includes('文档 1.pdf')")
    await click(find('[aria-label="下一页"]'))
    await until("document.body.innerText.includes('文档 2.pdf')")
    await click(button('详情'))
    await until("document.body.innerText.includes('测试错误详情')")
    await pause(370)
    const overflow=await evaluate(`[...document.querySelectorAll('[data-slot=sheet-content] pre,[data-slot=sheet-content] dd')].some(e=>e.scrollWidth>e.clientWidth+1)`)
    assert(!overflow)
    console.log('OAuth sharing, pagination and detail sheet passed')
    assert(Math.abs(coords.text-coords.badge)<=1.5)
    return
  }
  if (multiTest) {
    win.isFocused = () => true
    const menu = find('[aria-label="当前 Agent 权限"]')
    const approval = find('[aria-label="操作审批"]')
    const waiting = job => find('a[href*="parallel-' + job + '"] [aria-label="等待授权"]')
    const jump = job => click(find('a[href*="parallel-' + job + '"]'))
    const expectPrompt = job => until(approval + "?.innerText.includes('" + job + ".txt')")
    const begin = async (project, job) => {
      const action = find('[aria-label="在 ' + project + ' 新建对话"]')
      await until(action + '?.disabled === false')
      await click(action)
      await until(find('[data-draft-workspace]') + "?.innerText.includes('" + project + "')")
      await until(menu + "?.innerText.includes('请求批准')")
      await write(job)
      await click(find('form [aria-label="发送"]'))
      await until("location.hash.endsWith('parallel-" + job + "')")
    }
    for (const project of ['项目一', '项目二']) {
      folder = path.join(home, project)
      fs.mkdirSync(folder)
      await click(find('[aria-label="新建工作空间"]'))
      await until(find('#workspace-name'))
      await evaluate("document.querySelector('#workspace-name').value='" + project + "';document.querySelector('#workspace-name').dispatchEvent(new Event('input',{bubbles:true}))")
      await click(button('选择文件夹'))
      await until(button('创建工作空间') + '?.disabled === false')
      await click(button('创建工作空间'))
      await until('!' + find('#workspace-name'))
    }
    if (activityTest) {
      const fold = find('[aria-label="折叠或展开 项目一"]')
      const section = find('[aria-label="折叠或展开工作空间"]')
      await begin('项目一', 'A')
      await until(find('a[href*="parallel-A"] [aria-label="正在执行"]'))
      await begin('项目一', 'B')
      await expectPrompt('B1')
      await begin('项目一', 'C')
      await expectPrompt('C1')
      await click(button('拒绝'))
      await jump('B')
      await expectPrompt('B1')
      for (let i = 0; !finishJob.has('C') && i < 60; i++) await pause(50)
      finishJob.get('C')()
      await until(find('[data-workspace] a[href*="parallel-C"] [aria-label="任务结果未读"]'))
      const id = created[0]
      const group = '[data-workspace-activity="' + id + '"]'
      const list = find('[data-workspace="' + id + '"]')
      const count = selector => 'document.querySelectorAll(' + JSON.stringify(selector + ' [data-activity]') + ').length'
      const allThree = count(group) + ' === 3'
      assert.equal(await evaluate(count(group)), 0)
      const centerX = async el => evaluate('(() => { const rect = ' + el + '.getBoundingClientRect(); return rect.x + rect.width/2 })()')
      const reference = await centerX(find('[data-workspace] a[href*="parallel-C"] [aria-label="任务结果未读"]'))
      await click(fold)
      await until(allThree)
      const status = kind => find(group + ' [data-activity="' + kind + '"]')
      for (const kind of ['running','approval','unread']) await until(status(kind))
      const dotX = await centerX(status('unread'))
      assert.ok(Math.abs(reference - dotX) <= 1, 'Expected dot at ' + reference + ' but got ' + dotX)
      const manage = find('[aria-label="管理 项目一"]')
      const moveTo = async el => {
        const coords = await evaluate('(() => { const r = ' + el + '.getBoundingClientRect(); return { x: Math.round(r.x+r.width/2), y: Math.round(r.y+r.height/2) } })()')
        win.webContents.sendInputEvent({type: 'mouseMove', ...coords})
        await pause(120)
      }
      await pause(360)
      await moveTo(fold)
      await until(manage + '.offsetWidth > 0')
      assert.ok(await evaluate(manage + '.getBoundingClientRect().right <= ' + find(group) + '.getBoundingClientRect().left'))
      assert.equal(await centerX(status('unread')), dotX)
      await moveTo(editor)
      await until(manage + '.offsetWidth === 0')
      assert.equal(await centerX(status('unread')), dotX)
      console.log('Workspace and conversation dot centers:', dotX, reference)
      assert.equal(await evaluate('document.querySelectorAll("[data-workspace-activity]").length'), 1)
      await click(fold)
      await until(count(group) + ' === 0')
      await click(section)
      await until(count('[data-workspace-activity="all"]') + ' === 3')
      // Push all three conversations beyond the preview and the expanded list's viewport.
      conversations.unshift(...Array.from({length: 8}, (_, n) =>
        ({ id: 'hidden-' + n, workspaceId: id, title: '更近的对话 ' + n })))
      await click(section)
      await until(list + ".innerText.includes('更近的对话')")
      await until(allThree)
      assert.equal(expandedRequests, 0)
      const more = list + ".parentElement.querySelector(':scope > button[aria-expanded]')"
      await click(more)
      await until(list + ".querySelectorAll('a').length === 11")
      await evaluate(list + '.scrollTop = 0')
      await until(allThree)
      await evaluate(list + '.scrollTop = 9999')
      await until(count(group) + ' === 0')
      await click(more)
      await until(allThree)
      await click(status('unread'))
      await until("location.hash.endsWith('parallel-C') && document.body.innerText.includes('C已完成')")
      await until(count(group) + ' === 2 && !' + status('unread'))
      releaseFirst()
      await until(count(group) + ' === 1 && ' + status('approval') + ".getAttribute('aria-label').includes('2 个对话')")
      await click(status('approval'))
      await until(approval)
      console.log('Workspace activity passed: hidden and folded rows, scroll, approval, running and unread, independent navigation')
      return
    }
    if (noticeTest) {
      const dots = job => 'document.querySelectorAll(\'a[href*="parallel-' + job + '"] [aria-label="任务结果未读"]\').length'
      const getNotice = async (title, workspace) => {
        for (let i = 0; i < 60; i++) {
          const alert = alerts.find(n => n.title === title)
          if (alert) {
            assert.ok(alert.body.includes(workspace), alert.body)
            return alert
          }
          await pause(50)
        }
        assert.fail('Missing ' + title + ' in ' + alerts.map(n => n.title))
      }
      const finish = async job => {
        for (let i = 0; !finishJob.has(job) && i < 60; i++) await pause(50)
        assert.ok(finishJob.has(job))
        finishJob.get(job)()
      }
      await begin('项目一', 'A')
      await expectPrompt('A1')
      const request = await getNotice('等待授权 · A', '项目一')
      await begin('项目二', 'B')
      await expectPrompt('B1')
      await getNotice('等待授权 · B', '项目二')
      await click(button('拒绝'))
      request.emit('click')
      await expectPrompt('A1')
      await click(button('拒绝'))
      await evaluate("location.hash='/settings'")
      await until(find('[aria-label="任务完成提醒"]'))
      win.isFocused = () => false
      await finish('B')
      const resultB = await getNotice('任务完成 · B', '项目二')
      await finish('A')
      const resultA = await getNotice('任务完成 · A', '项目一')
      await until(dots('A') + ' === 2 && ' + dots('B') + ' === 2')
      resultB.emit('click')
      await until("location.hash.endsWith('parallel-B') && document.body.innerText.includes('B已完成')")
      await until(dots('A') + ' === 2 && ' + dots('B') + ' === 0')
      resultA.emit('click')
      await until("location.hash.endsWith('parallel-A') && document.body.innerText.includes('A已完成')")
      await until(dots('A') + ' === 0')
      await click(find('[aria-label="临时对话"]'))
      await until("location.hash.endsWith('temporary') && " + editor)
      await write('T')
      await click(find('form [aria-label="发送"]'))
      await expectPrompt('T1')
      await click(button('拒绝'))
      await jump('A')
      await until("location.hash.endsWith('parallel-A')")
      await finish('T')
      const temp = await getNotice('任务完成 · 临时对话', '默认工作空间')
      const tempDot = find('[aria-label="临时对话"] [aria-label="任务结果未读"]')
      await until(tempDot)
      temp.emit('click')
      await until("location.hash.endsWith('temporary') && document.body.innerText.includes('T已完成') && !" + tempDot)
      await begin('项目一', 'C')
      await expectPrompt('C1')
      await click(button('拒绝'))
      await evaluate("location.hash='/settings'")
      await click(find('[aria-label="任务完成提醒"]'))
      await until("localStorage.getItem('cognia.agent.completion-alerts') === 'false'")
      await finish('C')
      await until(dots('C') + ' === 2')
      await jump('C')
      await until(dots('C') + ' === 0')
      assert.ok(!alerts.some(n => n.title === '任务完成 · C'))
      console.log('Named notifications, independent deep links and read markers, temporary result and muted alerts passed')
      return
    }
    await begin('项目一', 'A')
    await until(find('a[href*="parallel-A"] [aria-label="正在执行"]'))
    await begin('项目二', 'B')
    await expectPrompt('B1')
    await click(menu)
    await click("[...document.querySelectorAll('[role=menuitem]')].find(el => el.innerText.includes('完全访问权限'))")
    await click(button('开启完全访问权限'))
    await until(menu + "?.innerText.includes('完全访问权限')")
    releaseFirst()
    await until(waiting('A'))
    await expectPrompt('B1')
    await begin('项目一', 'C')
    await expectPrompt('C1')
    await until(['A','B','C'].map(waiting).join(' && '))
    for (let i = 0; alerts.length < 3 && i < 40; i++) await pause(40)
    assert.equal(alerts.length, 3)
    alerts[1].emit('click')
    await expectPrompt('A1')
    assert.ok(await evaluate(approval + ".innerText.includes('项目一')"))
    assert.ok(await evaluate(menu + ".innerText.includes('请求批准')"))
    await click(find('[aria-label="停止生成"]'))
    await until('!' + waiting('A') + ' && ' + waiting('B') + ' && ' + waiting('C'))
    assert.ok(alerts[1].closedByTest)
    assert.ok(!alerts[0].closedByTest && !alerts[2].closedByTest)
    await jump('B')
    await expectPrompt('B1')
    await until(menu + "?.innerText.includes('完全访问权限')")
    await click(button('仅允许本次'))
    await until("document.body.innerText.includes('B已完成')")
    assert.equal(alerts.length, 3)
    assert.ok(await evaluate(waiting('C') + ' !== null'))
    await jump('C')
    await expectPrompt('C1')
    await click(button('仅允许本次'))
    await expectPrompt('C2')
    await click(button('拒绝'))
    await until("document.body.innerText.includes('C已完成')")
    assert.deepEqual(fs.readdirSync(path.join(home, '项目一')), ['C1.txt'])
    assert.deepEqual(fs.readdirSync(path.join(home, '项目二')).sort(), ['B1.txt','B2.txt'])
    assert.equal(rounds.get('A'), 1)
    assert.equal(created.length, 3)
    console.log('Three concurrent runs: workspace snapshots, approvals, permission changes, cancellation and output isolation passed')
    return
  }
  if (liveTest) {
    win.isFocused = () => true
    const stop = find('form [aria-label="停止生成"]')
    const send = find('form [aria-label="发送"]')
    const guide = find('form [aria-label="发送引导"]')
    const running = find('a[href*="workspace-test"] [aria-label="正在执行"]')
    const waiting = find('a[href*="workspace-test"] [aria-label="等待授权"]')
    const approval = find('[aria-label="操作审批"]')
    await until(send + '?.disabled')
    await write('后台运行测试')
    await click(send)
    await until(stop + ' && ' + running)
    assert.ok(!await evaluate(guide))
    await click(find('a[href*="history-0"]'))
    await until("location.hash.endsWith('history-0') && !" + stop)
    await click(find('a[href*="workspace-test"]'))
    await until(stop)
    await evaluate("location.hash='/settings'")
    await until(find('[aria-label="授权提醒"]'))
    assert.ok(releasePlan)
    releasePlan()
    await until(waiting)
    await pause(250)
    assert.equal(alerts.length, 1)
    assert.match(alerts[0].body, /返回对话/)
    assert.equal(await evaluate("location.hash"), '#/settings')
    alerts[0].emit('click')
    await until(approval + ' && ' + stop)
    await write('请核对结果')
    await until(guide + ' && !' + stop)
    await click(guide)
    await until(stop + ' && !' + guide)
    await evaluate("location.hash='/console/system/tool'")
    await until(find('#agent-tokenBudget'))
    const unlimited = "[...document.querySelectorAll('[data-setting-row]')].find(r => r.innerText.includes('不限制规划预算')).querySelector('[role=switch]')"
    await click(unlimited)
    await until(find('#agent-tokenBudget') + ".value === '0'")
    await click(button('保存配置'))
    for (let i = 0; !settings.agent && i < 40; i++) await pause(50)
    assert.equal(settings.agent?.tokenBudget, 0)
    await evaluate("location.hash='/chat/workspace-test'")
    await until(approval + " && document.body.innerText.includes('请核对结果')")
    await click(button('仅允许本次'))
    await until(running + ' && !' + waiting)
    for (let i = 0; !resumePlan && i < 60; i++) await pause(50)
    assert.ok(alerts[0].closedByTest)
    assert.ok(resumePlan)
    resumePlan()
    await until("document.body.innerText.includes('后台任务完成') && !" + running)
    assert.equal(liveCalls, 2)
    assert.equal(created.length, 1)
    await write('停止测试')
    await click(send)
    await until(approval)
    await click(stop)
    await until('!' + approval + ' && !' + waiting + ' && !' + stop)
    assert.ok(alerts[1].closedByTest)
    await click(find('[aria-label="临时对话"]'))
    await until("location.hash.endsWith('temporary') && " + editor)
    await write('临时授权')
    await click(send)
    await until(approval)
    await write('未发送的草稿')
    await evaluate("location.hash='/settings'")
    await until(find('[aria-label="临时对话"] [aria-label="等待授权"]'))
    await click(find('[aria-label="临时对话"]'))
    await until(approval + " && " + editor + ".innerText.includes('未发送的草稿')")
    await click(button('拒绝'))
    await until("document.body.innerText.includes('后台任务完成') && !" + guide)
    assert.equal(created.length, 2)
    console.log('live task, guidance, approval notification, navigation, unlimited budget and stop passed')
    return
  }
  if (featureTest) {
    win.isFocused = () => true
    assert.equal(await evaluate('window.electronAPI.notifyAgent({title:"示例",workspace:"默认工作空间",account:"77",started:1})'), false)
    win.isFocused = () => false
    const row = find('a[href*="history-0"]')
    await until(row)
    await evaluate(row + ".closest('li').dispatchEvent(new PointerEvent('pointerenter'))")
    const actions = row + '.nextElementSibling'
    await until(actions + '.offsetWidth > 0')
    assert.ok(await evaluate(row + '.getBoundingClientRect().right <= ' + actions + '.getBoundingClientRect().left'))
    await click(row)
    await until(actions + '.offsetWidth === 0')
    await click(find('[aria-label="临时对话"]'))
    await until("location.hash.endsWith('temporary') && " + editor)
    await pause(480)
    assert.equal(await evaluate('!!' + button('联网搜索')), false)
    assert.equal(await evaluate('document.body.innerText.includes("联网搜索已开启")'), false)
    await write('临时测试')
    await evaluate(editor + ".closest('form').requestSubmit()")
    await until("document.body.innerText.includes('临时任务完成')")
    await pause(200)
    assert.deepEqual(created, [])
    assert.equal(checks.requests.length, 2)
    assert.ok(checks.requests.every(r => r.temporary && !r.conversationId))
    assert.equal(checks.requests[1].workspaceId, 'default')
    assert.equal(checks.requests[1].webSearch, true)
    assert.equal(checks.notifications, 1)
    console.log('non-overlapping actions, temporary agent, auto search, background notification passed')
    await evaluate("location.hash='/settings'")
    await click(find('[aria-label="任务完成提醒"]'))
    await until("localStorage.getItem('cognia.agent.completion-alerts') === 'false'")
    await evaluate("location.hash='/chat/temporary'")
    await until(editor)
    await write('关闭提醒测试')
    await evaluate(editor + ".closest('form').requestSubmit()")
    await until("document.body.innerText.includes('临时任务完成')")
    await pause(200)
    assert.equal(checks.notifications, 1)
    await evaluate("location.hash='/settings'")
    await click(button('登录设备管理'))
    await until("document.body.innerText.includes('当前设备')")
    await click("[...document.querySelectorAll('article button')].find(el=>el.closest('article').innerText.includes('设备2'))")
    await click(button('确认退出'))
    await until("!document.body.innerText.includes('设备2')")
    await click(button('退出其他所有设备'))
    await click(button('确认退出'))
    await until(button('退出其他所有设备') + '?.disabled')
    assert.deepEqual(checks.revoked, ['2', 'others'])
    await evaluate("location.hash='/console/system/prompt'")
    await click(find('[aria-label="编辑内置 Python 与 LibreOffice UNO"]'))
    await until(find('textarea'))
    await evaluate("const input=document.querySelector('textarea'); input.value='custom'; input.dispatchEvent(new Event('input',{bubbles:true}))")
    await click(button('保存'))
    await until('!document.querySelector("textarea")')
    assert.deepEqual(checks.prompts, [{ templates: { 'agent.runtime': 'custom' } }])
    win.setSize(1080, 650)
    await evaluate("document.querySelectorAll('[data-sidebar=content] button[aria-expanded=false]').forEach(b=>b.click())")
    await pause(400)
    const sidebar = find('[data-sidebar=content]')
    await evaluate(sidebar + '.scrollTop=10000')
    await until(sidebar + '.scrollTop>0')
    assert.ok(await evaluate(`Math.abs(${sidebar}.scrollHeight - ${sidebar}.clientHeight - ${sidebar}.scrollTop) <= 1`))
    console.log('device management, prompt editor and console scrolling passed')
    return
  }
  if (process.argv.includes('--workspace-file')) {
    shell.openPath = async file => { openedFile = file; return '' }
    await click(find('[aria-label="新建工作空间"]'))
    await until(find('#workspace-name'))
    await evaluate("document.querySelector('#workspace-name').value='文件项目';document.querySelector('#workspace-name').dispatchEvent(new Event('input',{bubbles:true}))")
    await click(button('选择文件夹'))
    await until(button('创建工作空间') + '?.disabled === false')
    await click(button('创建工作空间'))
    await click(find('[aria-label="在 文件项目 新建对话"]'))
    await until(find('[data-draft-workspace]') + "?.innerText.includes('文件项目')")
    await write('文件卡片恢复测试')
    await evaluate(editor + ".closest('form').requestSubmit()")
    await click(button('仅允许本次'))
    const card = find('[data-output-file]')
    await until(card)
    const reopen = async () => {
      await click(button('新建对话'))
      await until('!' + card)
      await click(find('a[href*=custom-test]'))
      await until(card)
    }
    await reopen()
    if (process.platform === 'linux') await until(card + '?.querySelector("[data-default-app] img")?.naturalWidth > 0')
    await click(find('[aria-label="打开 验收报告.md"]'))
    await expectLaunch(1)
    assert.equal(openedFile, path.join(home, '验收报告.md'))
    fs.renameSync(openedFile, openedFile + '.moved')
    await reopen()
    await until(card + "?.innerText.includes('文件不存在')")
    openedFile = null
    await click(find('[aria-label="打开 验收报告.md"]'))
    await until("document.querySelector('[data-sonner-toast]')?.innerText.includes('文件不存在')")
    assert.equal(openedFile, null)
    console.log('History cards rehydrated from disk and report a moved file')
    return
  }
  if (process.argv.includes('--workspace-only')) {
    const menu = find('[data-slot=context-menu-content]')
    const right = async el => {
      await until(el)
      await evaluate(el + ".dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2,clientX:164,clientY:270}))")
      await until(menu)
    }
    const pick = async name => {
      await click(`[...document.querySelectorAll('[role=menuitem]')].find(el=>el.innerText.trim()==='${name}')`)
      await until('!' + menu)
      if (name !== '工作空间设置') await until("getComputedStyle(document.body).pointerEvents !== 'none'")
    }
    const row = find('[data-workspace=default] a[href*=history-0]')
    await right(row)
    const labels = await evaluate(menu + '.innerText')
    for (const s of ['置顶','收藏','归档','移动到工作空间']) assert(labels.includes(s), labels)
    await pick('收藏')
    const pin = find('[data-workspace=default] [aria-label="置顶 历史 0"]')
    await click(pin)
    await until(find('[data-workspace=default] [aria-label="取消置顶 历史 0"]'))
    assert(conversations[0].favorited)
    await click(find('[data-workspace=default] [aria-label="对话操作 历史 0"]'))
    await until(find('[data-slot=dropdown-menu-content]') + "?.innerText.includes('取消收藏')")
    await pick('取消收藏')
    await click(find('[data-workspace=default] [aria-label="归档 历史 0"]'))
    await until('!' + row)
    const setName = async name => {
      await until(find('#workspace-name'))
      await evaluate(`(() => {const el=document.querySelector('#workspace-name'); el.value='${name}'; el.dispatchEvent(new Event('input',{bubbles:true}))})()`)
    }
    await click(find('[aria-label="新建工作空间"]'))
    await setName('设计项目')
    await click(button('选择文件夹'))
    await until(button('创建工作空间') + '?.disabled === false')
    await click(button('创建工作空间'))
    await right(button('设计项目'))
    await pick('工作空间设置')
    await setName('新项目')
    const extra = path.join(home,'extra')
    fs.mkdirSync(extra)
    dialog.showOpenDialog = async () => ({canceled:false,filePaths:[extra]})
    await click(button('继续添加'))
    await until(find('[data-slot=dialog-content]') + "?.innerText.includes('extra')")
    await click(button('保存'))
    await right(button('新项目'))
    await pick('置顶')
    await until(button('新项目') + "?.title.includes('extra')")
    await right(button('新项目'))
    await until(menu + "?.innerText.includes('取消置顶')")
    await pick('归档工作空间')
    await until('!' + button('新项目'))
    await click(find('[aria-label="查看归档"]'))
    await until("document.body.innerText.includes('历史 0')")
    await evaluate("[...document.querySelectorAll('[role=tab]')].find(el=>el.innerText.trim()==='工作空间').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}))")
    await until(button('恢复工作空间'))
    await click(button('恢复工作空间'))
    await until(button('新项目'))
    console.log('Workspace context menus, conversation actions, settings, archive and restore passed')
    return
  }
  if (process.argv.includes('--outputs-only')) {
    shell.openPath = async file => { openedFile = file; return '' }
    shell.showItemInFolder = file => { revealedFile = file }
    await until(find('[aria-label="当前 Agent 权限"]'))
    await write('整理采购清单并生成交付文件')
    await evaluate(editor + ".closest('form').requestSubmit()")
    const summary = find('[data-agent-details]')
    for (const title of ['正在整理采购清单的设备明细', '正在生成设备清单和交付说明']) {
      await until(summary + "?.innerText.includes('" + title + "')")
      await click(button('仅允许本次'))
    }
    await until("document.querySelectorAll('[data-output-file]').length === 2")
    assert.equal(await evaluate("document.querySelectorAll('[data-agent-details]').length"), 1)
    assert(await evaluate(summary + "?.innerText.includes('已生成设备清单和交付说明')"))
    const shortcut = find('[data-default-app][aria-label$="设备清单.csv"]')
    if (process.platform === 'linux') {
      await until(shortcut + '?.querySelector("img")?.naturalWidth > 0')
      assert.equal(await evaluate(shortcut + '.title'), '使用 First 打开')
    }
    await click(shortcut)
    await expectLaunch(1)
    assert.equal(path.basename(openedFile), '设备清单.csv')
    const filename = openedFile
    if (process.platform === 'linux') {
      for (const [count, name] of [[2,'First'], [3,'Second']]) {
        await until('!' + find('[data-file-actions]'))
        await click(find('[aria-label="打开方式 设备清单.csv"]'))
        const item = `[...document.querySelectorAll('[role=menuitem]')].find(el=>el.innerText.includes('${name}'))`
        await until(item + '?.querySelector("img")?.naturalWidth > 0')
        await click(item)
        await expectLaunch(count, name)
        assert.equal(openedFile, filename)
      }
      await until('!' + find('[data-file-actions]'))
    }
    await click(find('[aria-label="打开方式 设备清单.csv"]'))
    await until(find('[data-file-actions]') + "?.innerText.includes('显示文件位置')")
    await pause(500)
    console.log(await evaluate(find('[data-file-actions]') + '.innerText'))
    if (process.env.COGNIA_OUTPUT_SCREENSHOT)
      fs.writeFileSync(process.env.COGNIA_OUTPUT_SCREENSHOT, (await win.webContents.capturePage()).toPNG())
    await click(`[...document.querySelectorAll('[role=menuitem]')].find(el=>el.innerText.includes('显示文件位置'))`)
    for (let i = 0; !revealedFile && i < 20; i++) await pause(50)
    assert.equal(revealedFile, openedFile)
    await until('!' + find('[data-file-actions]'))
    await click(find('[aria-label="打开方式 交付说明.md"]'))
    await click(find('[aria-label="下载 交付说明.md"]'))
    for (let i = 0; !fs.existsSync(result) && i < 20; i++) await pause(50)
    assert.equal(fs.readFileSync(result, 'utf8'), '# 交付说明')
    console.log('Live group titles, file cards, open, reveal and save passed')
    return
  }
  if (process.argv.includes('--permissions-only')) {
    const menu = find('[aria-label="当前 Agent 权限"]')
    const approval = find('[aria-label="操作审批"]')
    const choose = async label => {
      await until(menu + '?.disabled === false')
      await click(menu)
      await click(`[...document.querySelectorAll('[role=menuitem]')].find(el => el.innerText.includes('${label}'))`)
      if (label === '完全访问权限') await click(button('开启完全访问权限'))
      await until(menu + "?.innerText.includes('" + label + "')")
      await until("getComputedStyle(document.body).pointerEvents !== 'none'")
    }
    await until(menu + "?.innerText.includes('请求批准')")
    await write('任务中切换权限')
    await evaluate(editor + ".closest('form').requestSubmit()")
    await until(approval + "?.innerText.includes('check-1.txt')")
    await choose('完全访问权限')
    assert(await evaluate(approval + "?.innerText.includes('check-1.txt')"))
    await click(button('仅允许本次'))
    for (let i = 0; i < 80 && !resumePermissionTest; i++) await pause(50)
    assert.equal(permissionRound, 3, 'second write should run without requesting approval')
    assert(!await evaluate(approval))
    await choose('请求批准')
    resumePermissionTest()
    await until(approval + "?.innerText.includes('check-3.txt')")
    await click(button('拒绝'))
    await until("document.body.innerText.includes('权限切换检查结束')")
    console.log('Live permission change passed: pending preserved, next write automatic, third write asks again')
    return
  }
  if (process.argv.includes('--groups-only')) {
    const title = '将采购清单整理成 Word 文档并导出 PDF'
    const events = [
      ['list_directory', {}, '采购清单.xlsx', '我会先核对采购清单，再生成 Word 文档并导出 PDF。'],
      ['office_read', { path: '采购清单.xlsx' }, '8 项设备'],
      ['office_read', { path: '采购清单.xlsx', start: 'G1' }, '单价、总价'],
      ['write_file', { path: 'generate.py' }, '已写入'],
      ['read_file', { path: 'generate.py' }, '已核对'],
      ['run_command', { program: 'python3', args: ['generate.py'] }, { exit: 0, stdout: '采购清单.docx' }, '已核对 8 项设备的数量和金额。'],
      ['run_command', { program: 'soffice', args: ['--headless', '--convert-to', 'pdf', '采购清单.docx'] }, { exit: 0, stdout: '采购清单.pdf' }],
    ].map(([name, args, result, source], i) => ({
      kind: 'tool', name, source, round: i + 1, start: i * 100, end: i * 100 + 80, status: 'done',
      input: JSON.stringify(args), result: typeof result === 'string' ? result : JSON.stringify(result),
    }))
    endpoints['/chat/conversations/history-1'] = { ...draft, title, id: 'history-1', messages: [
      { id: 'a', role: 'user', content: title },
      { id: 'b', role: 'assistant', content: '已生成采购清单的 Word 文档和 PDF。', metrics: {
        execution: { started: Date.now() - 500, end: 500, events },
      } },
    ] }
    await click(find('a[href*=history-1]'))
    const groups = "document.querySelectorAll('[data-agent-details]')"
    await until(groups + '.length === 2')
    assert.equal(await evaluate("document.querySelectorAll('[data-agent-update]').length"), 2)
    assert(!await evaluate("document.body.innerText.includes('generate.py')"))
    await click(groups + '[1]')
    await until("document.body.innerText.includes('generate.py')")
    assert.equal(await evaluate(groups + "[0].getAttribute('aria-expanded')"), 'false')
    await click(find('[data-slot=trace-collapsible-content] [data-slot=trace-collapsible-trigger]'))
    await until(find('[data-command-result]') + "?.innerText.includes('成功')")
    const detail = await evaluate(find('[data-command-result]') + '.innerText')
    for (const text of ['python3 generate.py', '采购清单.docx', '退出码 0']) assert(detail.includes(text), detail)
    await pause(350)
    if (process.env.COGNIA_STAGE_SCREENSHOT)
      fs.writeFileSync(process.env.COGNIA_STAGE_SCREENSHOT, (await win.webContents.capturePage()).toPNG())
    await click(groups + '[1]')
    await until('!' + find('[data-command-result]'))
    console.log('Independent milestone groups and nested command details passed')
    return
  }
  await write('Draft')
  assert.equal(await evaluate(editor + '.textContent'), 'Draft', 'initial draft insertion')
  const bell = find('[aria-label="通知"]')
  await until(bell)
  const checkSpacing = async () => {
    const safe = await evaluate(`(() => {
      const bell = ${bell}.getBoundingClientRect()
      const preview = document.querySelector('.preview-controls')
      const rect = preview?.getBoundingClientRect() ?? navigator.windowControlsOverlay?.getTitlebarAreaRect()
      const main = document.querySelector('[data-slot=sidebar-inset]').getBoundingClientRect()
      const header = document.querySelector('[data-slot=sidebar-inset] > header').getBoundingClientRect()
      if (Math.round(bell.width) < 32 || header.right - bell.right > 36 || main.bottom > innerHeight + 1) return false
      if (document.documentElement.dataset.desktop === 'darwin') {
        return main.left >= 80 || main.top >= (rect?.bottom || 40)
      }
      return main.top >= (rect?.bottom || 36) && header.top >= main.top
    })()`)
    assert(safe, 'main must clear the caption vertically without pushing notifications inward')
  }
  await checkSpacing()
  for (const zoom of [1.25, 0.8, 1]) {
    win.webContents.setZoomFactor(zoom)
    await pause(240)
    await checkSpacing()
  }
  assert(!await evaluate("document.body.innerText.includes('/workspace 工作空间与权限') || document.body.innerText.includes('生成的文件请及时下载')"))
  await click(bell)
  await until(find('[data-slot=popover-content]'))
  await click(bell)
  await until('!' + find('[data-slot=popover-content]'))
  const switcher = find('[aria-label="窗口样式"]')
  const selectPlatform = async label => {
    await click(switcher)
    await until(find('[role=menuitemradio]'))
    await click(`[...document.querySelectorAll('[role=menuitemradio]')].find(el => el.innerText.trim() === '${label}')`)
    await until("getComputedStyle(document.body).pointerEvents !== 'none'")
  }
  for (const [platform, label] of [['darwin', 'macOS'], ['win32', 'Windows'], ['linux', 'Linux']]) {
    await selectPlatform(label)
    await until(`document.documentElement.dataset.desktop === '${platform}' && !!document.querySelector('.preview-controls')`)
    await checkSpacing()
    assert(!await evaluate(find('.preview-toolbar')))
    assert.equal(await evaluate("document.querySelector('.preview-controls').getBoundingClientRect().top"), 0)
    assert.equal(await evaluate("getComputedStyle(document.querySelector('[data-slot=sidebar-wrapper]')).backgroundImage"), 'none')
    if (platform === 'darwin') {
      for (const element of ["document.body", find('[data-slot=sidebar-wrapper]'), find('[data-sidebar=sidebar]'), button('默认工作空间') + '.parentElement']) {
        assert.equal(await evaluate('getComputedStyle(' + element + ').backgroundColor'), 'rgba(0, 0, 0, 0)')
      }
      assert(await evaluate(`(() => {
        const el = ${button('默认工作空间')}
        const rect = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(rect.left + 70, rect.top + rect.height / 2))
      })()`))
      await click(find('[data-slot=sidebar-trigger]'))
      await until("document.querySelector('[data-slot=sidebar-inset]').getBoundingClientRect().left < 20")
      await checkSpacing()
      await click(find('[data-slot=sidebar-trigger]'))
      await until("document.querySelector('[data-slot=sidebar-inset]').getBoundingClientRect().left > 260")
    }
    assert(await evaluate("document.querySelector('[data-composer-editor]').textContent === 'Draft'"))
  }
  await selectPlatform('跟随系统')
  await until('!' + find('.preview-controls'))
  if (process.platform !== 'darwin') await until("navigator.windowControlsOverlay.getTitlebarAreaRect().height >= 36")
  await checkSpacing()
  const picker = find('[data-model-effort]')
  const effort = find('input[name=reasoning-effort]:checked')
  const trigger = find('[data-slot="model-effort-trigger"]')
  assert(await evaluate(`(() => {
    const rect = ${trigger}.getBoundingClientRect()
    return ${trigger}.contains(document.elementFromPoint(rect.right - 10, rect.y + rect.height / 2))
  })()`), 'model trigger should be unobscured')
  await click(trigger)
  await until(effort)
  assert.equal(await evaluate("document.querySelectorAll('input[name=reasoning-effort]').length"), 6)
  assert.equal(await evaluate(effort + '.value'), 'high')
  assert(!await evaluate(find('[data-model-effort] button[aria-label="最低推理强度"]')))
  await click(find('input[name=reasoning-effort][value=xhigh]') + '.closest("label")')
  await until(effort + "?.value === 'xhigh'")
  const search = find('[aria-label="搜索模型"]')
  await until(search)
  await evaluate(`(() => {
    const input = ${search}
    input.value = 'Plain'
    input.dispatchEvent(new Event('input', { bubbles:true }))
  })()`)
  await until("document.querySelectorAll('[data-slot=command-item]').length === 1")
  await click(`[...document.querySelectorAll('[data-slot=command-item]')].find(el => el.innerText.trim() === 'Plain')`)
  await until('!' + picker)
  await click(trigger)
  await until(find('[data-slot=command-item]'))
  assert(await evaluate('!' + find('input[name=reasoning-effort]')))
  await click(`[...document.querySelectorAll('[data-slot=command-item]')].find(el => el.innerText.trim() === 'Test')`)
  await until('!' + picker)
  await click(trigger)
  await until(effort + "?.value === 'xhigh'")
  await click(trigger)
  await until('!' + picker)
  console.log('Platform preview, notification and model controls passed')
  const mode = find('[aria-label="对话模式"]')
  const preview = "document.querySelectorAll('[data-workspace=default] a').length"
  await until(preview + ' === 3')
  assert.equal(expandedRequests, 0)
  assert(!await evaluate(find('[aria-label="在 默认工作空间 新建对话"]')))
  assert(!await evaluate("document.querySelector('[data-sidebar=sidebar]').innerText.includes('产品手册')"))
  await click(button('展开更多'))
  await until(preview + ' === 5')
  await click(button('收起'))
  await until(preview + ' === 3')
  await click(button('默认工作空间'))
  await until(button('默认工作空间') + ".getAttribute('aria-expanded') === 'false'")
  await click(button('默认工作空间'))
  await until(mode)
  await click(find('[aria-label="新建工作空间"]'))
  await until(find('#workspace-name'))
  await evaluate(`(() => {
    const el = document.querySelector('#workspace-name')
    el.value = '试验项目'
    el.dispatchEvent(new Event('input', {bubbles:true}))
  })()`)
  await click(button('选择文件夹'))
  await until(button('创建工作空间') + '?.disabled === false')
  await click(button('创建工作空间'))
  await until(button('试验项目'))
  await until('!' + find('#workspace-name'))
  assert.equal(created.length, 0)
  assert(await evaluate(mode))
  await click(find('[aria-label="在 试验项目 新建对话"]'))
  await until('!' + mode)
  const workspaceBadge = find('[data-draft-workspace]')
  await until(workspaceBadge + "?.innerText.includes('试验项目')")
  assert.equal(created.length, 0)
  assert(!await evaluate(find('a[href*=custom-test]')))
  if (process.env.COGNIA_DRAFT_SCREENSHOT) {
    await pause(300)
    fs.writeFileSync(process.env.COGNIA_DRAFT_SCREENSHOT, (await win.webContents.capturePage()).toPNG())
  }
  const permission = find('[aria-label="当前 Agent 权限"]')
  await click(permission)
  await click(`[...document.querySelectorAll('[role=menuitem]')].find(el => el.innerText.includes('帮我批准'))`)
  await until(permission + "?.innerText.includes('帮我批准')")
  await click(permission)
  await click(`[...document.querySelectorAll('[role=menuitem]')].find(el => el.innerText.includes('完全访问权限'))`)
  await click(button('开启完全访问权限'))
  await until(permission + "?.innerText.includes('完全访问权限')")
  await until("getComputedStyle(document.body).pointerEvents !== 'none'")
  await write('授权检查')
  await evaluate("document.querySelector('[data-composer-editor]').closest('form').requestSubmit()")
  const adminApproval = find('[aria-label="操作审批"]')
  await until(adminApproval + "?.innerText.includes('管理员身份')")
  assert(await evaluate(adminApproval + ".innerText.includes('whoami')"))
  assert.equal(elevationCalls.length, 0)
  await until("document.querySelectorAll('a[href*=custom-test][data-active=true]').length === 2")
  assert.equal(created.length, 1)
  assert.notEqual(created[0], 'default')
  assert(await evaluate(find('[data-agent-update]') + "?.innerText.includes('我先执行命令')"))
  if (process.env.COGNIA_ELEVATION_SCREENSHOT) {
    await pause(250)
    fs.writeFileSync(process.env.COGNIA_ELEVATION_SCREENSHOT, (await win.webContents.capturePage()).toPNG())
  }
  await click(button('继续系统授权'))
  await until("document.body.innerText.includes('系统授权已取消')")
  await until("document.body.innerText.includes('授权测试结束')")
  assert.equal(elevationCalls.length, 1)
  assert.equal(elevationCalls[0].launcher, { win32: 'powershell.exe', linux: 'pkexec', darwin: 'osascript' }[process.platform])
  assert.equal(elevationCalls[0].options.shell, false)
  console.log('One-time elevated approval, OS launch and cancellation passed')
  const meters = find('[data-chat-metrics]:not([inert])')
  const meterText = () => evaluate(meters + '.innerText')
  const liveMeters = await meterText()
  for (const label of ['1 轮', '1 个工具步骤', '50 tok/s', '1.4K tok', '缓存命中 50%', '6%'])
    assert(liveMeters.includes(label), liveMeters)
  const checkMeters = async (large = false) => {
    for (const [index, name] of ['session', 'usage', 'context'].entries()) {
      const trigger = meters + '.querySelectorAll("button")[' + index + ']'
      const popup = find('[data-meter=' + name + ']')
      await evaluate(trigger + '.focus()')
      await until(popup)
      await pause(260)
      const text = await evaluate(popup + '.innerText')
      if (!large) {
        const expected = [['2 次', '4.0 秒', '125 ms'], ['1,400 tok', '1,200 tok', '600 tok'], ['600 tok', '9,400 tok', '80%']]
        for (const label of expected[index]) assert(text.includes(label), text)
      }
      const fits = await evaluate(`(() => {
        const panel = ${popup}
        const r = panel.getBoundingClientRect()
        return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight + 1
          && [panel, ...panel.querySelectorAll('header,dl,dt,dd,p,strong,span'), ${meters}].every(el =>
            el.scrollWidth <= el.clientWidth + 1 || el.clientWidth === 0)
      })()`)
      assert(fits, 'Overflow in ' + name + ' ' + text)
      if (!large && process.env.COGNIA_METER_SCREENSHOTS)
        fs.writeFileSync(path.join(process.env.COGNIA_METER_SCREENSHOTS, 'cognia-meter-' + name + '.png'),
          (await win.webContents.capturePage()).toPNG())
      await evaluate(trigger + '.blur()')
      await until('!' + popup)
    }
  }
  await checkMeters()
  await click(button('新建对话'))
  await until(permission + "?.innerText.includes('请求批准')")
  await until(mode)
  await click(button('新建对话'))
  await click(button('新建对话'))
  await until(workspaceBadge + "?.innerText.includes('默认工作空间')")
  assert(!await evaluate(find('a[href*=workspace-test]')))
  assert.equal(created.length, 1)
  assert.equal(await evaluate(preview), 3)
  const recentLink = id => `[...document.querySelectorAll('a[href*="${id}"]')].find(el=>!el.closest('[data-workspace]'))`
  const enterSelect = el => evaluate(el + ".dispatchEvent(new KeyboardEvent('keydown', {key:'Enter',bubbles:true,cancelable:true}))")
  await enterSelect(mode)
  const retrieval = `[...document.querySelectorAll('[role=option]')].find(el=>el.innerText.includes('检索'))`
  await until(retrieval)
  await enterSelect(retrieval)
  await until(mode + "?.innerText.includes('检索')")
  await until('!' + permission)
  await click(recentLink('custom-test'))
  await until('!' + mode + ' && ' + permission + '?.disabled === false')
  await until(meters)
  assert.equal(await meterText(), liveMeters)
  assert(await evaluate("document.body.innerText.includes('系统授权已取消')"))
  assert(await evaluate(find('[aria-label="查看链路"]') + ' != null'))
  await click(button('新建对话'))
  await until('!' + meters)
  await until(mode)
  endpoints['/chat/conversations/history-0'] = { id: 'history-0', title: '历史 0', workspaceId: 'default', messages: [
    { role: 'user', id: '1', content: 'one' }, { role: 'assistant', id: '2', content: 'two', metrics: {} },
    { role: 'user', id: '3', content: 'three' }, { role: 'assistant', id: '4', content: 'four', metrics: {
      usage: { promptTokens: 1000000000, completionTokens: 333333333, cacheHitTokens: 999999999,
        cacheMissTokens: 1, llmRounds: 2345, toolSteps: 5678, modelMs: 9749900, ttftMs: 8090050, toolMs: 5600000 },
      context: { usedTokens: 123456789, maxTokens: 1234567890, compressionThreshold: 85, compressed: true, droppedMessages: 9999999 }
    } },
  ] }
  await click(recentLink('history-0'))
  await until(meters + "?.innerText.includes('2 轮')")
  win.webContents.setZoomFactor(2)
  await pause(350)
  await checkMeters(true)
  win.webContents.setZoomFactor(1)
  await pause(350)
  await click(button('新建对话'))
  await until('!' + meters)
  endpoints['/chat/conversations/history-1'] = { id: 'history-1', title: '历史 1', workspaceId: 'default', messages: [
    { role: 'user', id: '1', content: '旧问题' },
    { role: 'assistant', id: '2', content: '旧回答', metrics: {
      usage: { promptTokens: 150, completionTokens: 3, legacy: true, estimated: true, cacheKnown: false },
      context: { usedTokens: 150, maxTokens: 10000 },
    } },
  ] }
  await until(mode)
  await click(recentLink('history-1'))
  await until(meters + "?.innerText.includes('≈153 tok')")
  assert(!/tok\/s|缓存命中|工具步骤/.test(await meterText()))
  await click(button('新建对话'))
  await until('!' + meters)
  console.log('Live and restored meters, legacy estimates, long counts and zoomed popup bounds passed')
  await until(mode + "?.innerText.includes('研究')")
  assert.equal(created.length, 1)
  if (process.env.COGNIA_WORKSPACE_SCREENSHOT) {
    await pause(400)
    fs.writeFileSync(process.env.COGNIA_WORKSPACE_SCREENSHOT, (await win.webContents.capturePage()).toPNG())
  }
  console.log('Workspace preview, explicit project creation and combined recent conversations passed')
  await evaluate(`(() => {
    const input = document.querySelector('input[type=file]')
    const files = new DataTransfer()
    files.items.add(new File(['Sample'], 'note.txt', {type:'text/plain'}))
    input.files = files.files
    input.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  await click(find('[data-slot=attachment-action]'))
  await until('!' + find('[data-slot=attachment]'))
  const key = value => evaluate(`document.querySelector('[data-composer-editor]').dispatchEvent(new KeyboardEvent('keydown', {
    key: ${JSON.stringify(value)}, bubbles: true, cancelable: true
  }))`)
  const current = find('[data-slot=command-item][data-current=true]')
  const list = find('[data-slot=command-list]')
  await write('参考 @')
  await until(current)
  assert.equal(await evaluate("document.querySelectorAll('[data-slot=command-item]').length"), 31)
  assert(!await evaluate(list + ".innerText.includes('待索引')"))
  assert(await evaluate(list + ".getBoundingClientRect().width > document.querySelector('[data-composer-editor]').closest('form').clientWidth - 8"))
  await key('ArrowUp')
  await until(current + "?.innerText.includes('@开源动态')")
  await until(list + '.scrollTop > 0')
  await key('ArrowDown')
  await until(current + "?.innerText.includes('@产品手册')")
  await key('Escape')
  await until('!' + list)
  assert.equal(await evaluate("document.querySelector('[data-composer-editor]').textContent"), '参考 @')
  await write('参考 @不存在')
  await until(list + "?.innerText.includes('没有匹配的频道')")
  await key('Enter')
  assert.equal(turns.length, 0)
  await write('参考 @研发')
  await until(current + "?.innerText.includes('@技术规范')")
  await key('Tab')
  await until(current + "?.innerText.includes('@开源动态')")
  assert(await evaluate("document.activeElement === document.querySelector('[data-composer-editor]')"))
  assert(await evaluate("document.querySelector('[data-slot=command-item][aria-selected=true]')?.innerText.includes('@技术规范')"))
  await key('Enter')
  await until('!' + list)
  assert(await evaluate("document.activeElement === document.querySelector('[data-composer-editor]') && document.activeElement.textContent === '参考 ' && getSelection().anchorOffset === 3"))
  await write('参考 @产品')
  await click(current)
  await until('!' + list)
  await write('@1/scratch')
  assert(!await evaluate(list))
  console.log('Channel command panel passed')
  const chips = "document.querySelectorAll('[data-inline-skill]')"
  const caret = async (node, offset) => {
    await evaluate(`getSelection().collapse(${node}, ${offset})`)
    await pause(100)
  }
  await write('请检查报告')
  await caret(editor + '.firstChild', 1)
  await insert('/校对')
  await until(current + "?.innerText.includes('校对助手')")
  await click(current)
  await until(chips + '.length === 1')
  assert.equal(await evaluate(editor + '.textContent'), '请/校对助手检查报告')
  await key('Backspace')
  await until(chips + '.length === 0')
  assert.equal(await evaluate(editor + '.textContent'), '请检查报告')
  await insert('/校对')
  await click(current)
  await until(chips + '.length === 1')
  await caret(editor, 1)
  await key('Delete')
  await until(chips + '.length === 0')
  assert.equal(await evaluate(editor + '.textContent'), '请检查报告')
  await write('请使用/校对')
  await click(current)
  await until(chips + '.length === 1')
  await insert('检查文字，再用/排版')
  await until(current + "?.innerText.includes('排版规范')")
  await key('Enter')
  await until(chips + '.length === 2')
  await insert('整理格式。Generate report')
  assert.equal(await evaluate(editor + '.textContent'), '请使用/校对助手检查文字，再用/排版规范整理格式。Generate report')
  if (process.env.COGNIA_INLINE_SCREENSHOT) {
    await pause(350)
    fs.writeFileSync(process.env.COGNIA_INLINE_SCREENSHOT, (await win.webContents.capturePage()).toPNG())
  }
  console.log('Inline skill insertion, Delete, Backspace and multiple skills passed')
  await evaluate("document.querySelector('[data-composer-editor]').closest('form').requestSubmit()")
  const approval = find('[aria-label="操作审批"]')
  await until(approval + "?.innerText.includes('report.md')")
  assert(await evaluate(approval + ".innerText.includes('result text')"))
  assert(await evaluate(find('[data-agent-update]') + "?.innerText.includes('我先整理材料')"))
  await click(button('仅允许本次'))
  await until(approval + "?.innerText.includes('public example')")
  assert(await evaluate("document.body.innerText.includes('public example')"))
  assert(await evaluate("document.body.innerText.includes('报告已写入并核对')"))
  await click(button('拒绝'))
  await until(find('.citation-web-marker a'))
  if (process.env.COGNIA_STAGE_SCREENSHOT) {
    await pause(300)
    fs.writeFileSync(process.env.COGNIA_STAGE_SCREENSHOT, (await win.webContents.capturePage()).toPNG())
  }
  assert.equal(webCalls, 0)
  assert.equal(turns.length, 6)
  assert.match(turns[1].supplementalContext, /Output cut off/)
  assert(turns.slice(0, -1).every(turn => turn.jsonOutput === true))
  assert(!turns.at(-1).jsonOutput)
  assert.equal(await evaluate("document.querySelectorAll('[data-agent-update]').length"), 2)
  assert(!await evaluate("document.body.innerText.includes('逐步解说') || document.body.innerText.includes('missing.md')"))
  assert.equal(turns[0].outputLimit, 3072)
  assert(!await evaluate(find('[data-agent-progress]')))
  assert((await meterText()).includes('4 个工具步骤'))
  assert.deepEqual(created, [created[0], 'default'])
  assert.deepEqual(turns.at(-1).execution.events.filter(span => span.kind === 'tool').map(e => e.status), ['done', 'failed', 'done', 'denied'])
  assert.deepEqual(turns.at(-1).channelIds, ['31', '32', '1'])
  assert(turns.every(turn => turn.effort === 'xhigh'))
  assert.equal(turns.at(-1).workspaceId, 'default')
  assert.equal(turns.at(-1).conversationId, draft.id)
  for (const turn of turns) {
    assert.equal(turn.skillRefs.length, 2)
    assert.equal(turn.skillRefs[0].localInstructions, 'Check facts.')
    assert.equal(turn.skillRefs[1].id, '17')
    for (const ref of turn.skillRefs) assert(turn.messages.at(-1).content.startsWith('/' + ref.name, ref.start))
  }
  assert(!await evaluate("document.body.innerText.includes('任务时间轴')"))
  assert.equal(await evaluate(chips + '.length'), 0)
  assert(await evaluate("document.body.innerText.includes('已拒绝')"))
  await click(find('[data-agent-details]'))
  await until("document.body.innerText.includes('missing.md')")
  await click(find('[data-slot=trace-collapsible-content] [data-slot=trace-collapsible-trigger]'))
  await until("document.querySelectorAll('[data-slot=code-block-content]').length >= 2")
  assert(await evaluate("document.body.innerText.includes('result text')"))
  await click(find('.citation-web-marker a'))
  await until("document.body.innerText.includes('Source title')")
  await click(find('[aria-label="打开方式 report.md"]'))
  await click(find('[aria-label="下载 report.md"]'))
  for (let i = 0; !fs.existsSync(result) && i < 50; i++) await pause(60)
  assert.equal(fs.readFileSync(result, 'utf8'), 'result text')
  assert.equal(fs.existsSync(path.join(home, '.cognia', 'workspace', 'report.md')), false)
  await click(find('[aria-label="查看链路"]'))
  const axis = find('[data-trace-plot]')
  const rows = "document.querySelectorAll('[data-trace-row]')"
  await until(axis)
  await pause(600)
  const count = await evaluate(rows + '.length')
  assert(count >= 9)
  const plot = await evaluate(axis + '.getBoundingClientRect().toJSON()')
  const drag = (type, ratio) => win.webContents.sendInputEvent({ type, x: Math.round(plot.left + plot.width * ratio),
    y: Math.round(plot.top + 20), button: 'left', modifiers: ['leftButton'], clickCount: 1 })
  drag('mouseDown', 0.15)
  await pause(90)
  drag('mouseMove', 0.65)
  await pause(90)
  drag('mouseUp', 0.65)
  await until(rows + '.length < ' + count)
  await click(button('全部时间'))
  await until(rows + '.length === ' + count)
  await click(`[...${rows}].find(el=>el.innerText.includes('写入文件'))`)
  const info = find('[aria-label="轨迹详情"]')
  await until(info + "?.innerText.includes('result text')")
  await pause(200)
  if (process.env.COGNIA_TRACE_SCREENSHOT)
    fs.writeFileSync(process.env.COGNIA_TRACE_SCREENSHOT, (await win.webContents.capturePage()).toPNG())
  win.webContents.setZoomFactor(2)
  await pause(300)
  assert(await evaluate(info + '.getBoundingClientRect().width > innerWidth * 0.9'))
  win.webContents.setZoomFactor(1)
  await pause(300)
  await click(button('Schema'))
  await until(info + "?.innerText.includes('UTF-8')")
  await click(button('计时'))
  await until(info + "?.innerText.includes('相对起点')")
  await click(find('[aria-label="关闭轨迹详情"]'))
  await click(`[...${rows}].find(el=>el.innerText.includes('用户输入'))`)
  await click(button('原始内容'))
  await until(info + "?.innerText.includes('Generate report')")
  await click(find('[aria-label="关闭轨迹详情"]'))
  await evaluate(`(() => {
    const el = document.querySelector('[aria-label="搜索轨迹"]')
    el.value = '已拒绝'
    el.dispatchEvent(new Event('input', {bubbles:true}))
  })()`)
  await until(rows + '.length === 2')
  await click(find('[data-slot=sheet-content] > button:last-child'))
  await until('!' + axis)
  console.log('Trace timeline, range filter, search and inspector passed')
  await click(button('新建对话'))
  await until(workspaceBadge)
  await write('断流检查')
  await evaluate("document.querySelector('[data-composer-editor]').closest('form').requestSubmit()")
  await until(find('[data-agent-error]') + "?.innerText.includes('回答流意外中断')")
  await until("document.body.innerText.includes('已生成的部分回答')")
  await until('!' + find('[aria-label="停止生成"]'))
  await click(button('新建对话'))
  await until(workspaceBadge)
  await click(recentLink('failed-test'))
  await until("document.body.innerText.includes('回答流意外中断')")
  assert(await evaluate("document.body.innerText.includes('已生成的部分回答')"))
  console.log('Interrupted response retained with its error in history')
  await click(button('新建对话'))
  await until(workspaceBadge)
  await write('规划回退检查')
  await evaluate("document.querySelector('[data-composer-editor]').closest('form').requestSubmit()")
  await until("document.body.innerText.includes('根据现有信息完成回答')")
  await until('!' + find('[aria-label="停止生成"]'))
  assert.equal(invalidPlans, 3)
  assert(await evaluate("document.body.innerText.includes('未能解析下一步操作')"))
  assert(await evaluate('!' + find('[data-agent-error]')))
  console.log('Invalid plans stop at the retry limit and fall back to an answer')
  await click(find('[aria-label="打开开发链路"]'))
  await until("document.body.innerText.includes('本机研究任务')")
  await click(`[...document.querySelectorAll('[data-slot=sheet-content] button')].find(el=>el.innerText.includes('历史记录测试'))`)
  await click(button('时序'))
  await until(rows + '.length === 3')
  await click(`[...${rows}].find(el=>el.innerText.includes('web_search'))`)
  await until(info + "?.innerText.includes('search result')")
  await click(find('[data-slot=sheet-content] > button:last-child'))
  await until('!' + axis)
  await evaluate("location.hash='/console/system/tool'")
  await until(find('#agent-maxSteps'))
  await evaluate(`(() => {
    const el = document.querySelector('#agent-maxSteps')
    el.value = '42'
    el.dispatchEvent(new Event('input', {bubbles:true}))
  })()`)
  await click(button('保存配置'))
  for (let i = 0; !settings.agent && i < 40; i++) await pause(50)
  assert.equal(settings.agent?.maxSteps, 42)
  assert.equal(settings.agent?.tokenBudget, 256000)
  console.log('Historical trace and Console settings passed')
  await evaluate("location.hash='/console/org/tree'")
  await until(find('[data-slot=sidebar-inset] > header > .window-actions'))
  await checkSpacing()
  await click(bell)
  await until(find('[data-slot=popover-content]'))
  console.log('AI Elements desktop smoke test passed')
}

app.once('browser-window-created', (_, win) => {
  const wc = win.webContents
  wc.once('did-finish-load', async () => {
    await wc.executeJavaScript("localStorage.setItem('cognia.access_token','test-only'); location.hash='/chat'")
    wc.once('did-finish-load', () => check(win).then(() => app.quit()).catch(error => {
      console.error(error)
      app.exit(1)
    }))
    wc.reload()
  })
})
app.once('quit', () => { try { fs.rmSync(home, { recursive: true, force: true }) } catch {} })
setTimeout(() => app.exit(2), 65000).unref()
require('../dist-electron/main.cjs')
