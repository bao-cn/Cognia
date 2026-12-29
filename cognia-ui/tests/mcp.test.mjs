import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { connectPlugin, endpoint } from '../electron/mcp-client.ts'
import { PluginStore } from '../electron/mcp-store.ts'
import { pluginTask } from '../electron/mcp-task.ts'
import { react } from '../electron/agent.ts'
import { saveHistory } from '../src/lib/agent-history.ts'
import { presets } from '../src/lib/plugin-catalog.ts'

const vault = { seal: async()=>undefined, open: async()=>assert.fail() }
async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(),'cognia-mcp-test-'))
  const store = new PluginStore(dir,vault)
  const controller = new AbortController()
  t.after(async()=>{controller.abort(); store.dispose(); await rm(dir,{recursive:true,force:true})})
  return {dir,store,signal:controller.signal,configure: action=>store.configure(action,controller.signal,assert.fail)}
}
test('embedded plugins work offline, restore by account, and revoke in-flight snapshots', async t => {
  assert.equal(presets.length,11)
  const {dir,store,signal,configure}=await fixture(t)
  for(const id of ['mermaid','plantuml']) await configure({type:'save',input:{id}})
  const saved = await new PluginStore(dir,vault).list()
  assert.equal(saved.length,2)
  assert.deepEqual(await new PluginStore(path.join(dir,'other'),vault).list(),[])
  const invoke=pluginTask(store,saved.map(p=>p.id),signal)
  const run=(name,args)=>invoke(name,args,async()=>'ask',assert.fail)
  const actions = [{tool:'mcp_list',arguments:{plugin:'mermaid'}},{tool:'mcp_call',arguments:{plugin:'mermaid',tool:'create_diagram',arguments:{source:'graph LR; A-->B'}}},{tool:'finish'}]
  const result = await react([], {cancelled:()=>false,report(){},infer:async prompt=>{
    assert.match(prompt,/mermaid/)
    return JSON.stringify(actions.shift())
  }},run,'ask',{allowed:['mcp_list','mcp_call'],plugins:saved.map(({id,name})=>({id,name}))})
  assert.match(result,/graph LR/)
  await run('mcp_list',{plugin:'plantuml'})
  assert.match(await run('mcp_call',{plugin:'plantuml',tool:'create_diagram',arguments:{source:'A -> B'}}),/@startuml/)
  await configure({type:'disable',id:'mermaid'})
  await assert.rejects(run('mcp_list',{plugin:'mermaid'}),/未启用/)
  await configure({type:'remove',id:'mermaid'})
  assert.equal((await store.list()).length,1)
})
test('custom stdio is inert until approved and call approval is independent', async t=>{
  const {dir,store,signal,configure}=await fixture(t)
  const script=path.join(dir,'fixture.cjs')
  await writeFile(script,`
    require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
      const {method,id,params}=JSON.parse(line)
      if(id===undefined) return
      const result=method==='initialize'?{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'local',version:'1'}}:
        method==='tools/list'?{tools:[{name:'greet',inputSchema:{type:'object'}}]}:
        {content:[{type:'text',text:'hello '+params.arguments.name}]}
      console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
    })
  `)
  await configure({type:'save',input:{name:'test',transport:'stdio',command:process.execPath,args:[script]}})
  const plugin=(await store.list())[0].id
  const invoke=pluginTask(store,[plugin],signal)
  const policy=async stdio=>{assert(stdio); return 'auto'}
  assert.match(await invoke('mcp_list',{plugin},policy,async()=>false),/拒绝/)
  assert.match(await invoke('mcp_list',{plugin},policy,async()=>true),/greet/)
  const args={plugin,tool:'greet',arguments:{name:'Cognia'}}
  assert.match(await invoke('mcp_call',args,policy,async()=>false),/拒绝/)
  assert.match(await invoke('mcp_call',args,policy,async()=>true),/hello Cognia/)
  await assert.rejects(invoke('mcp_call',{plugin,tool:'unknown'},policy,assert.fail))
})
test('custom HTTP uses Streamable HTTP, pagination and bearer, secrets stay local',async t=>{
  const {dir,store,signal,configure}=await fixture(t)
  const token='secret-example-value'
  const server=createServer(async(req,res)=>{
    if(req.method!=='POST') return res.writeHead(405).end()
    assert.equal(req.headers.authorization,'Bearer '+token)
    let data=''
    for await(const chunk of req) data+=chunk
    const {id,method,params}=JSON.parse(data)
    if(id===undefined) return res.writeHead(202).end()
    const result=method==='initialize'?{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'remote',version:'1'}}:
      method==='tools/list'?{tools:[{name:params?.cursor?'b':'a',inputSchema:{type:'object'}}],nextCursor:params?.cursor?undefined:'2'}:
      {content:[{type:'text',text:'success '+token}]}
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id,result}))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  const url='http://127.0.0.1:'+server.address().port+'/mcp'
  const input={name:'test HTTP',transport:'http',auth:'bearer',url,token}
  await configure({type:'save',input})
  const [saved]=await store.list()
  assert(saved.sessionOnly)
  assert.deepEqual(saved.tools,['a','b'])
  assert(!JSON.stringify(saved).includes(token))
  assert(!(await readFile(path.join(dir,'plugins.json'),'utf8')).includes(token))
  const plugin=saved.id
  const invoke=pluginTask(store,[plugin],signal)
  const run=(name,args)=>invoke(name,args,async()=>'full',assert.fail)
  assert.match(await run('mcp_list',{plugin,tool:'b'}),/inputSchema/)
  const value=await run('mcp_call',{plugin,tool:'b'})
  assert.match(value,/success/)
  assert(!value.includes(token))
  await assert.rejects(configure({type:'save',input:{...input,id:plugin,url:url+'/changed',token:''}}),/令牌/)
  for(const bad of ['http://example.com/mcp','file:///secret','https://user:key@example.com','https://example.com/?access_token=abc']) assert.throws(()=>endpoint(bad))
})
test('DingTalk gateway keys stay in the vault across reconnect, approval and tool calls',async t=>{
  const {dir,signal}=await fixture(t)
  const secrets = new Map()
  const keyring = {
    async seal(data) { const id=String(secrets.size); secrets.set(id,data); return id },
    async open(id) { return secrets.get(id) },
  }
  const original=globalThis.fetch
  t.after(()=>{globalThis.fetch=original})
  const store = new PluginStore(dir,keyring)
  const base='https://mcp-gw.dingtalk.com'
  const token=base+'/server/docs?key=personal-key'
  const save = (url, id='dingtalk') => store.configure({type:'save',input:{id,token:url}},signal,assert.fail)
  let requests=0
  globalThis.fetch=async(input,init)=>{
    requests++
    assert.equal(String(input),token)
    assert.equal(init.redirect,'error')
    assert.equal(new Headers(init.headers).has('authorization'),false)
    if (init.method!=='POST') return new Response(null,{status:405})
    const {id,method,params}=JSON.parse(init.body)
    if(id===undefined) return new Response(null,{status:202})
    const result=method==='initialize'?{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'mock',version:'1'}}:
      method==='tools/list'?{tools:[{name:'read_doc',inputSchema:{type:'object'}}]}:
      {content:[{type:'text',text:'document '+token+' personal-key'}]}
    return Response.json({jsonrpc:'2.0',id,result})
  }
  for (const bad of [base+'/server/a', token+'&key=extra', token+'#more', token.replace('.com','.com.example.org'),
    token.replace('https:', 'http:'), token.replace('server','other'), token.replace('docs','..')])
    await assert.rejects(save(bad),/Streamable HTTP/)
  assert.equal(requests,0)
  assert.throws(()=>endpoint(token))
  await save(token)
  store.dispose()
  assert.doesNotMatch(await readFile(path.join(dir,'plugins.json'),'utf8'),/personal-key|server\/docs/)
  const restored=new PluginStore(dir,keyring)
  t.after(()=>restored.dispose())
  const plugins=await restored.list()
  assert.equal(plugins[0].url,base)
  const invoke=pluginTask(restored,['dingtalk'],signal)
  const run=(name,approve)=>invoke(name,{plugin:'dingtalk',tool:'read_doc'},async()=>'ask',async request=>{
    assert.doesNotMatch(JSON.stringify(request),/personal-key|server\/docs/)
    return approve
  })
  assert.match(await run('mcp_list',true),/read_doc/)
  assert.match(await run('mcp_call',false),/拒绝/)
  const result=await run('mcp_call',true)
  assert.match(result,/document/)
  assert.doesNotMatch(result,/personal-key|server\/docs/)
  await restored.configure({type:'disable',id:'dingtalk'},signal,assert.fail)
  await assert.rejects(run('mcp_call',true),/未启用/)
})
test('MCP details and credentials are excluded from chat history',()=>{
  const span={kind:'tool',name:'mcp_call',status:'done',start:0,end:1,round:1,input:'{"plugin":"github","tool":"read","arguments":{"text":"private-input"}}',result:'private-output'}
  const saved = JSON.stringify(saveHistory({started:Date.now(),events:[span]},'1'))
  assert.match(saved,/github/)
  assert.doesNotMatch(saved,/private/)
})
test('OAuth callback binds state to PKCE and exchanges the code before tool discovery',async t=>{
  const original=globalThis.fetch
  t.after(()=>{globalThis.fetch=original})
  const base='https://mcp.example.test'
  let verifier, challenge
  globalThis.fetch=async(input,init={})=>{
    const url=new URL(input)
    if(url.hostname==='127.0.0.1') return original(input,init)
    assert.equal(url.origin,base)
    if(url.pathname.includes('oauth-protected-resource'))
      return Response.json({resource:base+'/mcp',authorization_servers:[base]})
    if(url.pathname.includes('oauth-authorization-server'))
      return Response.json({issuer:base,authorization_endpoint:base+'/authorize',token_endpoint:base+'/token',
        registration_endpoint:base+'/register',response_types_supported:['code'],code_challenge_methods_supported:['S256']})
    if(url.pathname==='/register') return Response.json({client_id:'cognia-test',...JSON.parse(init.body)})
    if(url.pathname==='/token') {
      const body=new URLSearchParams(init.body)
      assert.equal(body.get('code'),'fake-code')
      verifier=body.get('code_verifier')
      return Response.json({access_token:'token-after-auth',token_type:'Bearer'})
    }
    if(init.method!=='POST') return new Response(null,{status:405})
    if(new Headers(init.headers).get('authorization')!=='Bearer token-after-auth')
      return new Response(null,{status:401,headers:{'WWW-Authenticate':'Bearer resource_metadata="'+base+'/.well-known/oauth-protected-resource/mcp"'}})
    const {id,method,params}=JSON.parse(init.body)
    if(id===undefined) return new Response(null,{status:202})
    const result=method==='initialize'?{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'mock',version:'1'}}:{tools:[]}
    return Response.json({jsonrpc:'2.0',id,result})
  }
  const secret={}
  const session=await connectPlugin({transport:'http',url:base+'/mcp',auth:'oauth'},secret,AbortSignal.timeout(10000),async()=>{},async link=>{
    const params=new URL(link).searchParams
    challenge=params.get('code_challenge')
    const target=new URL(params.get('redirect_uri'))
    target.searchParams.set('code','fake-code')
    target.searchParams.set('state','wrong')
    assert.equal((await fetch(target)).status,400)
    target.searchParams.set('state',params.get('state'))
    assert.equal((await fetch(target)).status,200)
  })
  await session.close()
  assert(challenge && verifier)
  assert.equal(secret.tokens.access_token,'token-after-auth')
})

test('registered presets use the browser, scope, one-time callback and PKCE without user-supplied credentials', async t=>{
  const {authorize,registered} = await import('../electron/mcp-oauth.ts')
  const {createHash} = await import('node:crypto')
  assert(!presets.some(p=>p.auth==='bearer'))
  const tenant='00112233-4455-6677-8899-aabbccddeeff'
  const hosts={github:'github.com',drive:'accounts.google.com',onedrive:'login.microsoftonline.com'}
  for (const [id,host] of Object.entries(hosts)) {
    const plugin={...presets.find(p=>p.id===id)}
    assert(registered(plugin))
    const secret={}
    let redirect,challenge,refreshes=0
    const broker = {
      registration:async name=>{ assert.equal(name,id); return {clientId:'public-id',tenant,scope:'read'} },
      exchange:async (name,signal,grant)=>{
        assert.equal(name,id)
        if(grant.refreshToken) {
          assert.equal(grant.refreshToken,'refresh')
          refreshes++
          return {accessToken:'renewed',expiresIn:3600}
        }
        assert.equal(grant.code,'code')
        assert.equal(grant.port,Number(redirect.port))
        assert.equal(createHash('sha256').update(grant.verifier).digest('base64url'),challenge)
        return {accessToken:'token',refreshToken:'refresh',expiresIn:1}
      },
    }
    const signal=AbortSignal.timeout(5000)
    await authorize(plugin,secret,signal,broker,async href=>{
      const url=new URL(href)
      assert.equal(url.hostname,host)
      const q=url.searchParams
      assert.equal(q.get('scope'),'read')
      assert.equal(q.get('client_id'),'public-id')
      assert.equal(q.get('code_challenge_method'),'S256')
      challenge=q.get('code_challenge')
      redirect=new URL(q.get('redirect_uri'))
      assert.equal(redirect.hostname,'127.0.0.1')
      redirect.searchParams.set('code','code')
      redirect.searchParams.set('state','wrong')
      assert.equal((await fetch(redirect)).status,400)
      redirect.searchParams.set('state',q.get('state'))
      assert.equal((await fetch(redirect)).status,200)
      assert.equal((await fetch(redirect)).status,400)
    })
    if (id==='onedrive') assert(plugin.url.includes(tenant))
    assert.equal(secret.tokens.access_token,'token')
    assert(await authorize(plugin,secret,signal,broker))
    assert.equal(secret.tokens.access_token,'renewed')
    assert.equal(secret.tokens.refresh_token,'refresh')
    assert(!await authorize(plugin,secret,signal,broker))
    assert.equal(refreshes,1)
  }
})
test('cancelling or denying a browser grant never saves a preset',async t=>{
  const {store,signal}=await fixture(t)
  const broker = {registration:async()=>({clientId:'client',scope:'read'}),exchange:assert.fail}
  const action = {type:'save',input:{id:'github'}}
  await assert.rejects(store.configure(action,signal,async href=>{
    const q=new URL(href).searchParams
    const uri=new URL(q.get('redirect_uri'))
    uri.searchParams.set('state',q.get('state'))
    uri.searchParams.set('error','access_denied')
    await fetch(uri)
  },broker),/未获得授权/)
  const controller = new AbortController()
  await assert.rejects(store.configure(action,controller.signal,async()=>controller.abort(),broker),/取消/)
  assert.deepEqual(await store.list(),[])
})
test('model instructions stay English while localized status remains in the UI', async()=>{
  let status
  const result=await react([], {cancelled:()=>false,progress:event=>{status=event.notice},
    report(){},infer:async()=>assert.fail()},async()=>assert.fail(),'ask',{allowed:[],agent:{tokenBudget:1}})
  assert.match(status,/预算/)
  assert.match(result,/planning budget/)
  assert.doesNotMatch(result,/\p{Script=Han}/u)
})

test('diagram export reuses chat source locally after discovery and still respects revocation',async t=>{
  const {store,signal,configure}=await fixture(t)
  await configure({type:'save',input:{id:'mermaid'}})
  const previousDiagram='erDiagram\n  EMPLOYEE ||--o{ SALARY : earns'
  const invoke=pluginTask(store,['mermaid'],signal,undefined,async(engine,source)=>{
    assert.equal(engine,'mermaid')
    assert.equal(source,previousDiagram)
    return readFile(new URL('../src/assets/plugins/drive.png',import.meta.url))
  })
  const output={images:[],paths:[]}
  const run=(name,args)=>invoke(name,args,async()=>'full',assert.fail,undefined,output)
  const call={plugin:'mermaid',tool:'export_png',arguments:{previous:true}}
  await assert.rejects(run('mcp_call',call),/mcp_list/)
  const actions=[
    {tool:'mcp_list',arguments:{plugin:'mermaid',query:'export png image'}},
    {tool:'mermaid.export_png',arguments:{previous:true}},
    {tool:'finish'}
  ]
  await react([],{previousDiagram,report(){},cancelled:()=>false,infer:async()=>JSON.stringify(actions.shift())},
    run,'ask',{plugins:[{id:'mermaid',name:'Mermaid'}],allowed:['mcp_list','mcp_call','write_file']})
  assert.equal(output.images.length,1)
  await configure({type:'disable',id:'mermaid'})
  await assert.rejects(run('mcp_call',call),/未启用/)
})

test('retry recovers the last explicitly requested exporter and PNG goal across an interrupted turn', async () => {
  const {diagramContext}=await import('../src/lib/diagram-context.ts')
  const messages=[
    {role:'assistant',content:'```mermaid\nerDiagram\n  A ||--o{ B : has\n```'},
    {role:'user',content:'我要插入word文件，所以请你生成图片'},
    {role:'assistant',content:'只能返回源码'},
    {role:'user',content:'你应该用draw.io创建'},
    {role:'assistant',content:'规划任务时出错'},
    {role:'user',content:'重试'},
    {role:'assistant',content:'已停止生成'},
  ]
  const retry=history=>diagramContext([...history,{role:'user',content:'重试'}])
  assert.equal(retry(messages).resumeDiagram,'drawio')
  assert.equal(retry(messages).previousDiagram,'erDiagram\n  A ||--o{ B : has')
  assert.equal(retry([...messages,{role:'user',content:'换个项目'}]).resumeDiagram,undefined)
  assert.equal(retry([...messages,{role:'user',content:'不要图片了'}]).resumeDiagram,undefined)
  assert.equal(retry(messages.slice(2)).resumeDiagram,undefined)
})

test('custom MCP icon survives reload and edits, rejects URLs and can be cleared', async t => {
  const {dir,store,configure} = await fixture(t)
  const icon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAAAAADH8yjkAAAAIElEQVR4nO3BgQAAAADDoPlTX+AIVQEAAAAAAAAAAHwDJGAAAVWkzOIAAAAASUVORK5CYII='
  const input = {name:'custom',transport:'stdio',command:process.execPath,args:[]}
  await configure({type:'save', input:{...input,icon}})
  const [saved] = await new PluginStore(dir,vault).list()
  assert.equal(saved.icon,icon)
  input.id = saved.id
  await configure({type:'save',input})
  assert.equal((await store.list())[0].icon,icon)
  await assert.rejects(configure({type:'save',input:{...input,icon:'https://example.org/track'}}),/图标/)
  await configure({type:'save',input:{...input,icon:''}})
  assert.equal((await new PluginStore(dir,vault).list())[0].icon,undefined)
})
