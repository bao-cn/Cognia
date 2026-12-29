// Isolated desktop integration test after pnpm build:desktop. No live account or provider.
const { app, session } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'cognia-delivery-')))
for (const key of ['home', 'userData', 'temp']) app.setPath(key, home)
delete process.env.VITE_DEV_SERVER_URL
app.whenReady().then(() => {
  for (const protocol of ['http','https']) session.defaultSession.protocol.handle(protocol, request => {
    if (!new URL(request.url).pathname.endsWith('/chat/tools/desktop')) return new Response('', {status:403})
    return Response.json({code:0,data:{plan:'',answer:'',allowed:['office_create','office_edit','office_read','run_command','list_directory'],
      agent:{permissionCeiling:'full'}}})
  })
})

async function run() {
  const api = window.electronAPI
  const approvals = [], cards = [], events = []
  async function turn(conversation, started, mode, ...actions) {
    api.session.updateAccess('local-test')
    await api.runAgent('42', [], {
      started(){}, cancelled:()=>false,
      approve:async request=>{ approvals.push(request.name); return true },
      download:file=>cards.push(file.name),
      report:event=>{ if(event.status==='done') events.push(event) },
      infer:async ()=>JSON.stringify(actions.shift() ?? {tool:'finish'}),
    },'default',()=>mode,{conversation, started})
  }
  await turn('one',1,'ask',{tool:'office_create', arguments:{output:'@1/intro.pptx',slides:[{title:'管理学院'}]}})
  await turn('one',2,'auto',{tool:'office_edit',arguments:{path:'@1/intro.pptx',output:'@1/report.pptx',
    changes:[{appendSlide:{title:'第二页'}}]}})
  await turn('one',3,'full',{tool:'run_command',arguments:{program:'python3',args:['-c',
    'from zipfile import ZipFile; print("ppt/slides/slide2.xml" in ZipFile("report.pptx").namelist())']}})
  await turn('two',4,'auto',{tool:'list_directory',arguments:{path:'@1'}})
  const history = await api.outputs('42','one',[1,2,3])
  return {approvals,cards,events,history}
}
app.once('browser-window-created', (_, win) => {
  win.show = () => {}
  win.webContents.once('did-finish-load', async () => {
    try {
      const {approvals,cards,events,history} = await win.webContents.executeJavaScript('(' + run.toString() + ')()')
      assert.equal(events.length,4)
      for (const event of events) assert(!event.failed,event.output)
      assert.deepEqual(approvals,['office_create'])
      assert.deepEqual(cards,['intro.pptx','report.pptx'])
      assert.equal(JSON.parse(events[1].output).slides,2)
      assert.match(JSON.parse(events[2].output).stdout,/True/)
      assert.doesNotMatch(events[3].output,/pptx/)
      assert.equal(history[1][0].temporary,false)
      assert.equal(history[2][0].missing,false)
      console.log('Default chat across three turns, UNO, Python, approval levels, file cards and chat isolation passed')
      app.quit()
    } catch (error) {
      console.error(error)
      app.exit(1)
    }
  })
})
app.once('quit',()=>fs.rmSync(home,{recursive:true,force:true}))
setTimeout(()=>app.exit(2),90000).unref()
require('../dist-electron/main.cjs')
