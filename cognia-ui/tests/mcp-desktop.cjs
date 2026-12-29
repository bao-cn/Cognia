// Exercises the packaged bridge and the real plugin page with an isolated desktop profile.
const {app, session, shell} = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'cognia-plugin-ui-'))
for(const key of ['home','userData','temp']) app.setPath(key,home)
delete process.env.VITE_DEV_SERVER_URL
const account = {id:'77',username:'tester',roles:[{code:'ADMIN'}],permissions:['chat:use','chat:read'],teams:[],channels:[]}
const api = {
  '/auth/me':account,'/profiles/me':account,'/settings/public':{siteName:'Cognia',defaultLanguage:'zhCn'},
  '/chat/models':[], '/chat/capabilities':{}, '/chat/workspaces/preview':[], '/chat/conversations':[],
  '/chat/tools/desktop': {account:'77',allowed:['mcp_list','mcp_call','run_command'],plan:'',answer:'',agent:{permissionCeiling:'full'}},
}
const oauthOnly = process.argv.includes('--oauth-only')
const collaboration = process.argv.includes('--collaboration')
const launches = []
if (oauthOnly || collaboration) {
  const realFetch = globalThis.fetch
  const redirectUri='https://app.example/oauth/callback?provider=GITHUB'
  let relay
  const tenant='00112233-4455-6677-8899-aabbccddeeff'
  shell.openExternal=async href=>{
    const url=new URL(href)
    launches.push(url.hostname)
    assert.equal(url.searchParams.get('code_challenge_method'),'S256')
    let callback=new URL(url.searchParams.get('redirect_uri'))
    if (url.hostname==='github.com') {
      assert.equal(callback.href,redirectUri)
      assert.equal(url.searchParams.get('state'),relay.state)
      assert.match(relay.state,/^mcp-/)
      callback=new URL('http://127.0.0.1:'+relay.port+'/')
    }
    assert.equal(callback.hostname,'127.0.0.1')
    callback.searchParams.set('state',url.searchParams.get('state'))
    callback.searchParams.set('code','fixture-code')
    assert.equal((await realFetch(callback)).status,200)
  }
  globalThis.fetch=async(input,init={})=>{
    const url=new URL(input)
    if (url.hostname === 'mcp.feishu.cn' && url.pathname.includes('oauth-protected-resource'))
      return Response.json({resource:'https://mcp.feishu.cn/mcp',authorization_servers:['https://accounts.feishu.cn/mcp'],
        scopes_supported:['mcp-tool:docs:search-doc']})
    if (url.hostname === 'accounts.feishu.cn' && url.pathname.includes('oauth-authorization-server'))
      return Response.json({issuer:'https://accounts.feishu.cn/mcp',authorization_endpoint:'https://accounts.feishu.cn/oauth/v2/mcp/authorize',
        registration_endpoint:'https://open.feishu.cn/open-apis/app/v1/dcr',token_endpoint:'https://accounts.feishu.cn/oauth/v3/token',
        response_types_supported:['code'],token_endpoint_auth_methods_supported:['none'],code_challenge_methods_supported:['S256']})
    if (url.href === 'https://open.feishu.cn/open-apis/app/v1/dcr') {
      const body = JSON.parse(init.body)
      assert.equal(body.scope,'mcp-tool:docs:search-doc')
      return Response.json({client_id:'fixture-app',...body})
    }
    if (url.href === 'https://accounts.feishu.cn/oauth/v3/token') return Response.json({access_token:'fixture-token',token_type:'Bearer'})
    if (url.pathname.includes('/chat/tools/oauth/')) {
      assert.equal(new Headers(init.headers).get('authorization'),'Bearer test-only')
      if(url.pathname.endsWith('/start')) {
        const data={clientId:'public',tenant,scope:'read'}
        if(url.pathname.endsWith('/github/start')) {
          relay=JSON.parse(init.body)
          data.redirectUri=redirectUri
        }
        return Response.json({code:0,data})
      }
      if(url.pathname.endsWith('/github')) assert.equal(JSON.parse(init.body).state,relay.state)
      assert.equal(JSON.parse(init.body).code,'fixture-code')
      return Response.json({code:0,data:{accessToken:'fixture-token',expiresIn:3600}})
    }
    if(url.pathname.includes('oauth-protected-resource'))
      return url.hostname==='mcp.atlassian.com'
        ? Response.json({resource:url.origin+'/v2/mcp',authorization_servers:['https://auth.atlassian.com']})
        : Response.json({resource:url.origin+'/mcp',authorization_servers:[url.origin]})
    if(url.pathname.includes('oauth-authorization-server'))
      return Response.json({issuer:url.origin,authorization_endpoint:url.origin+'/authorize',token_endpoint:url.origin+'/token',
        registration_endpoint:url.origin+'/register',response_types_supported:['code'],code_challenge_methods_supported:['S256']})
    if(url.pathname==='/register') return Response.json({client_id:'fixture-app',...JSON.parse(init.body)})
    if(url.pathname==='/token') return Response.json({access_token:'fixture-token',token_type:'Bearer'})
    if(init.method!=='POST') return new Response(null,{status:405})
    if (url.hostname === 'mcp-gw.dingtalk.com') {
      assert.equal(init.redirect,'error')
      assert.equal(url.searchParams.get('key'),'fixture-'+url.pathname.split('/').pop())
    } else assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-token')
    const {id,method,params}=JSON.parse(init.body)
    if(id===undefined) return new Response(null,{status:202})
    const result=method==='initialize'?{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'mock',version:'1'}}
      :{tools:[{name:'hello',inputSchema:{type:'object'}}]}
    return Response.json({jsonrpc:'2.0',id,result})
  }
}
app.whenReady().then(()=>{
  for (const protocol of ['http','https']) session.defaultSession.protocol.handle(protocol,request=>{
    const key = new URL(request.url).pathname.replace('/api/v1','')
    return Response.json({code:0,data:api[key] ?? []})
  })
})
async function check(win) {
  const wc = win.webContents
  const run = js=>wc.executeJavaScript(js)
  const until=async fn=>{
    for(let i=0;i<80;i++){
      if(await run('Boolean('+fn+')'))return
      await new Promise(resolve=>setTimeout(resolve,100))
    }
    console.error((await run('document.body.innerText')).slice(0,800))
    throw Error('Timeout: '+fn)
  }
  const button = name=>'[...document.querySelectorAll("button")].find(b=>b.innerText.trim()==='+JSON.stringify(name)+')'
  await until('document.querySelectorAll("section[aria-label=插件目录] article").length===11')
  await until('[...document.querySelectorAll("article img")].filter(i => i.clientWidth && i.complete && i.naturalWidth > 0).length === 11')
  if (collaboration) {
    const card = name => '[...document.querySelectorAll("article")].find(a=>a.querySelector("h3").innerText==='+JSON.stringify(name)+')'
    const connected = async name => {
      await until('!document.querySelector("[role=dialog]")')
      await until(card(name)+'?.querySelector("[role=switch]")?.getAttribute("aria-checked")==="true"')
    }
    await run(card('飞书')+'.querySelector("footer button").click()')
    await connected('飞书')
    assert.deepEqual(launches,['accounts.feishu.cn'])
    await run(card('钉钉')+'.querySelector("footer button").click()')
    for (const name of ['docs','calendar']) {
      if (name === 'calendar') await run('document.querySelector("[aria-label=添加钉钉服务]").click()')
      await until('document.querySelector("#dingtalk-address[type=password]")')
      await run(`for (const [id,value] of Object.entries({'dingtalk-name':'${name}','dingtalk-address':'https://mcp-gw.dingtalk.com/server/${name}?key=fixture-${name}'})){
        const el=document.getElementById(id)
        el.value=value
        el.dispatchEvent(new Event('input',{bubbles:true}))
      }`)
      await run(button('保存并连接')+'.click()')
      await connected('钉钉 · '+name)
    }
    await run(card('钉钉 · calendar')+'.querySelector("footer button").click()')
    await until('document.querySelector("#dingtalk-address")')
    assert.equal(await run('document.querySelector("#dingtalk-address").value'),'')
    assert(!await run('document.body.innerText.includes("fixture-")'))
    console.log('Feishu PKCE + two independent DingTalk services connected in the plugin library')
    return
  }
  if (oauthOnly) {
    for (const [name,host] of Object.entries({GitHub:'github.com','Google Drive':'accounts.google.com',OneDrive:'login.microsoftonline.com',
      Notion:'mcp.notion.com',Linear:'mcp.linear.app',Jira:'auth.atlassian.com'})) {
      const item='[...document.querySelectorAll("article")].find(a=>a.querySelector("h3").innerText==='+JSON.stringify(name)+')'
      await run(item+'.querySelector("footer button").click()')
      assert(!await run('document.querySelector("#plugin-token, #tenant-id")'))
      await until(item+'.innerText.includes("1 个工具")')
      assert.equal(launches.at(-1),host)
      await until('!document.querySelector("[role=dialog]")')
    }
    assert.equal(launches.length,6)
    console.log('All six preset OAuth buttons connect with a single click and no manual credentials')
    return
  }
  await new Promise(resolve=>setTimeout(resolve,350))
  if(process.env.COGNIA_MCP_CAPTURE) fs.writeFileSync(process.env.COGNIA_MCP_CAPTURE,(await wc.capturePage()).toPNG())
  await run(button('添加 MCP 服务器')+'.click()')
  await until('document.querySelector("#plugin-url")')
  await run('document.querySelector("#plugin-url").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))')
  await until('!document.querySelector("#plugin-url")')
  const card='[...document.querySelectorAll("article")].find(a=>a.innerText.includes("Mermaid"))'
  await run(card+'.querySelector("button").click()')
  await until(button('保存并启用'))
  await run(button('保存并启用')+'.click()')
  await until(card+'.innerText.includes("1 个工具")')
  const events=await run(`(async()=>{
    let events=[]
    const actions=[{tool:'mcp_list',arguments:{plugin:'mermaid'}},{tool:'mcp_call',arguments:{plugin:'mermaid',tool:'create_diagram',arguments:{source:'flowchart LR; A-->B'}}},{tool:'finish'}]
    await window.electronAPI.runAgent('77',[],{started(){},cancelled:()=>false,report:e=>events.push(e),infer:async prompt=>JSON.stringify(actions.shift())},'default',()=>'ask',{conversation:'mcp',started:123})
    return events
  })()`)
  assert.equal(events.length,4)
  assert.match(events[3].output,/flowchart LR/)
  await run(card+'.querySelector("[role=switch]").click()')
  await until(card+'.innerText.includes("已停用")')
  await run(card+'.querySelector("footer button").click()')
  await until(button('移除'))
  await run(button('移除')+'.click()')
  await until(button('确认移除'))
  await run(button('确认移除')+'.click()')
  await until('!'+card+'.querySelector("[role=switch]")')
  console.log('Discover, custom server form, embedded MCP via ReAct, toggle and delete passed')
}
app.once('browser-window-created',(_,win)=>{
  if (process.env.COGNIA_MCP_CAPTURE) win.show=()=>win.showInactive()
  else win.show=()=>{}
  const wc=win.webContents
  wc.once('did-finish-load',async()=>{
    await wc.executeJavaScript("localStorage.setItem('cognia.access_token','test-only'); location.hash='/discover?tab=plugins'")
    wc.once('did-finish-load',()=>check(win).then(()=>app.quit()).catch(error=>{console.error(error);app.exit(1)}))
    wc.reload()
  })
})
app.once('quit',()=>fs.rmSync(home,{recursive:true,force:true}))
setTimeout(()=>app.exit(2),40000).unref()
require('../dist-electron/main.cjs')
