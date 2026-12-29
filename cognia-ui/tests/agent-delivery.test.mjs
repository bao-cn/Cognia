import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rename, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { conversationFolder, cleanupResearch, isScratch, persistOutputs, registerOutput, registeredFile, restoreOutputs } from '../electron/local-files.ts'
import { runNative } from '../electron/native.ts'
import { scopeAction } from '../electron/scope.ts'
import { approvalReason, permission, restrictMode } from '../electron/policy.ts'
import { react } from '../electron/agent.ts'
import { actionFailure } from '../electron/agent-action.ts'
import { saveHistory } from '../src/lib/agent-history.ts'

test('default workspace persists per chat across turns and output registry restart', async t => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'cognia-turns-')))
  t.after(async () => { cleanupResearch(); await rm(base, { recursive: true, force: true }) })
  const dir = path.join(base, 'server', '42')
  const chat = {conversation:'chat1', started: 12345}
  const root = await conversationFolder(base, dir, chat.conversation)
  const user2 = await conversationFolder(base, path.join(base, 'server', '43'), chat.conversation)
  const chat2 = await conversationFolder(base, dir, '../../chat2')
  assert.equal(path.dirname(chat2), base)
  assert.equal(new Set([root, user2, chat2]).size, 3)
  const signal = new AbortController().signal
  const script = 'scratch/intro.py'
  const run = (name, args) => runNative(root, name, args, signal)
  await run('write_file', {path:script, content:'# 学院'})
  const bytes = Buffer.byteLength('# 学院')
  const append = {path:script, appendLines:['print("ready")'], expectedBytes:bytes}
  await run('edit_file', append)
  await assert.rejects(run('edit_file', append), /字节/)
  assert.equal(await run('read_file',{path:script}), '# 学院\nprint("ready")')
  await assert.rejects(run('write_file',{path:'fake.pptx',content:'xml'}), /文本工具/)
  assert(isScratch(root,path.join(root,script)))
  const out = path.join(root, 'report.md')
  await run('write_file',{path:'report.md',content:'original'})
  const files = new Map()
  const card = await registerOutput(out,'42',files)
  await persistOutputs(dir,chat,{id:'default',roots:[root]},'42',files)
  cleanupResearch()
  const next = await conversationFolder(base,dir,chat.conversation)
  assert.equal(next,root)
  assert.equal(await readFile(path.join(next,script),'utf8'), '# 学院\nprint("ready")')
  const restore = () => restoreOutputs(dir,chat,[{id:'default',roots:[base]}],'42')
  assert.equal((await restore())[0].id,card.id)
  assert.equal((await registeredFile(card.id,'42')).file,out)
  await rename(out,out+'.moved')
  assert.equal((await restore())[0].missing,true)
  await rename(root,root+'.bak')
  await symlink(chat2,root,'junction')
  await assert.rejects(conversationFolder(base,dir,chat.conversation), /链接/)
})

test('Office outputs follow the same access levels, scope and policy ceiling as commands', () => {
  const root = path.resolve('project')
  for (const name of ['office_create','office_convert','office_edit','run_command']) {
    assert.equal(permission(name,'read'),'deny')
    assert.equal(permission(name,'off'),'deny')
    assert.notEqual(permission(name,'ask'),'deny')
    assert(approvalReason('ask',name,false))
    assert(approvalReason('auto',name,true))
    assert.equal(!!approvalReason('auto',name,false), name === 'run_command')
    assert.equal(approvalReason('full',name,false),'')
    assert(approvalReason(restrictMode('full','ask'),name,false))
  }
  assert(approvalReason('full','run_command',false,true))
  assert(scopeAction([root],'office_create',{output:'../out.pptx'}).external)
  assert(scopeAction([root],'office_convert',{path:'../report.docx',output:'@1/report.pdf'}).external)
  assert.throws(()=>scopeAction([root],'office_create',{output:'@1/out.pptx',images:['../photo.png']}))
  const inside = scopeAction([root],'office_create',{output:'@1/out.pptx',images:['@1/photo.png']})
  assert.equal(inside.paths.at(-1),path.join(root,'out.pptx'))
  assert.deepEqual(inside.args.images,['photo.png'])
})

test('delivery recovers early finish and malformed, oversized actions without replaying a write', async () => {
  const action = JSON.stringify({tool:'office_create',arguments:{output:'@1/学院.pptx',slides:[{title:'管理学院'}]}})
  const finish = '{"tool":"finish"}'
  const answers = [finish, '{"tool":"office_create","arguments":{', JSON.stringify({tool:'write_file',arguments:{content:'x'.repeat(26000)}}), action, action, finish]
  const prompts = [], tools = []
  await react([], { goal:'生成一份 PPTX 介绍', cancelled:()=>false, report(){},
    infer: async value => {prompts.push(value); return answers.shift()} },
    async name => { tools.push(name); return '{"verified":true,"slides":1}' },
    'ask', { allowed:['office_create','office_edit','write_file','edit_file','run_command'],runtime:true,agent:{maxRetries:2} })
  assert.deepEqual(tools,['office_create'])
  assert.match(prompts[1], /No matching output/)
  assert.match(prompts[2], /appendSlide/)
  assert.match(prompts[3], /appendLines/)
  assert.match(prompts[5], /Duplicate action blocked/)
  assert.match(prompts[0], /built-in Python/)
  assert.equal(answers.length,0)
})

test('failed planning trace retains bounded diagnostics only', () => {
  assert.equal(actionFailure('{"x":',false),'规划 JSON 不完整')
  assert.equal(actionFailure('{}',false),'规划动作结构无效')
  assert.equal(actionFailure('{}',true),'规划输出被截断')
  const events = [{kind:'model',name:'规划 JSON 不完整',status:'failed',round:2,start:1,end:2,
    result:{characters:127,outputLimit:4096,completionTokens:4096,truncated:false,raw:'private'}},
    {kind:'tool',name:'office_create',status:'done',round:3,start:3,end:4,input:'{"slides":[{"title":"secret text"}]}'}]
  const stored=JSON.stringify(saveHistory({started:Date.now(),events},'1'))
  assert.match(stored,/4096/)
  assert.doesNotMatch(stored,/private|secret text/)
})
