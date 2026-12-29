import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rename, writeFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { workspaceState } from '../electron/workspace-state.ts'
import { persistOutputs, registerOutput } from '../electron/local-files.ts'
import { execFileSync } from 'node:child_process'

async function setup(t) {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), 'cognia-archive-')))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const a = path.join(dir, 'a'), b = path.join(dir, 'b')
  await mkdir(a)
  await mkdir(b)
  const run = action => workspaceState(dir, action, new Map([['a', a], ['b', b]]))
  const ws = (await run({create:'第一组', folders:['a']})).entries[1]
  return {dir, a, b, run, ws}
}

test('pin below default, configure only native grants, and keep settings across archive and restore', async t => {
  const { run, a, b, ws } = await setup(t)
  const id = (await run({create:'第二组', folders:['b']})).entries[2].id
  await run({pin:id, pinned:true})
  await run({select:id})
  await assert.rejects(run({configure:id, name:'改名', access:'read', folders:[a]}))
  await assert.rejects(run({configure:id, name:'改名', access:'read', folders:[]}))
  await run({configure:id, name:'改名', access:'read', folders:[b,'a']})
  await run({archive:id, archived:true})
  const restored = await run('get')
  assert.deepEqual(restored.entries.map(w => w.id), ['default', id, ws.id])
  assert.equal(restored.name, '改名')
  assert.equal(restored.access, 'read')
  assert.deepEqual(restored.roots, [b,a])
  assert(restored.archived)
  await assert.rejects(run({pin:'default', pinned:false}))
  await assert.rejects(run({archive:'default', archived:true}))
  assert.equal((await run({archive:id, archived:false})).archived, false)
})

test('new main process restores output by conversation and turn, then reports a moved file', async t => {
  const {dir, a, ws} = await setup(t)
  const file = path.join(a, '报价单.pdf')
  await writeFile(file, 'result')
  const grant = new Map()
  const doc = await registerOutput(file, '123', grant)
  const turn = { conversation:'history', started:123456789 }
  await persistOutputs(dir, turn, ws, '123', grant)
  const child = `
    import assert from 'node:assert/strict'
    import {restoreOutputs,registeredFile,revokeRemovedOutputs} from './electron/local-files.ts'
    const {dir,turn,ws,file,doc,missing} = JSON.parse(process.argv[1])
    const results = await restoreOutputs(dir,turn,[ws],'123')
    assert.equal(results[0].name,doc.name)
    assert.equal(results[0].missing,missing)
    assert.deepEqual(await restoreOutputs(dir,turn,[],'123'),[])
    assert.deepEqual(await restoreOutputs(dir,{...turn,started:1},[ws],'123'),[])
    await assert.rejects(registeredFile(doc.id,'456'))
    if(missing) await assert.rejects(registeredFile(doc.id,'123'),/文件不存在/)
    else assert.equal((await registeredFile(doc.id,'123')).file,file)
    revokeRemovedOutputs('123', [])
    await assert.rejects(registeredFile(doc.id,'123'),/已失效/)
  `
  const check = missing => execFileSync(process.execPath,['--experimental-strip-types','--input-type=module','-e',child,JSON.stringify({dir,turn,ws,file,doc,missing})])
  check(false)
  await rename(file,file+'.moved')
  check(true)
})
