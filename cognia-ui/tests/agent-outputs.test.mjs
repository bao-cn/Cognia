import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, link, unlink } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { commandOutputs, trackWriter } from '../electron/command-outputs.ts'
import { registerOutput, registeredFile, cleanupResearch } from '../electron/local-files.ts'
import { collectImage, previewImage, saveImages } from '../electron/output-images.ts'
import { imageInstructions } from '../electron/agent.ts'
import { parseAction } from '../electron/agent-action.ts'
import { saveHistory, restoreSteps } from '../src/lib/agent-history.ts'
import { executionGroups, groupSummary } from '../src/components/agent-steps.ts'

test('parallel tasks in a shared directory only claim their own declared outputs', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'cognia-parallel-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const a = await commandOutputs([dir], dir, ['a.pdf'])
  const b = await commandOutputs([dir], dir, ['b.pdf'])
  t.after(a.close)
  t.after(b.close)
  await writeFile(path.join(dir, 'a.pdf'), 'A')
  await writeFile(path.join(dir, 'b.pdf'), 'B')
  assert.deepEqual(await a.collect(), [path.join(dir, 'a.pdf')])
  assert.deepEqual(await b.collect(), [path.join(dir, 'b.pdf')])
  const c = await commandOutputs([dir], dir, [])
  t.after(c.close)
  const native = trackWriter(dir)
  await writeFile(path.join(dir, 'native.txt'), 'native tool')
  native.close()
  assert.deepEqual(await c.collect(), [])
  const solo = await commandOutputs([dir], dir, [])
  t.after(solo.close)
  await writeFile(path.join(dir, 'solo.pdf'), 'solo')
  assert.deepEqual(await solo.collect(), [path.join(dir, 'solo.pdf')])
})

test('discover real project outputs, exclude unchanged inputs, and recheck on open', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'cognia-generated-'))
  t.after(async () => { cleanupResearch(); await rm(dir, {recursive: true, force: true}) })
  const report = path.join(dir, '报价单.docx')
  const pdf = path.join(dir, 'out', '报价单.pdf')
  await mkdir(path.dirname(pdf))
  await writeFile(path.join(dir, 'old.pdf'), 'do not display')
  const monitor = await commandOutputs([dir], dir, ['@1/out/报价单.pdf', '@1/old.pdf', '@1/../escaped.pdf'])
  t.after(monitor.close)
  await writeFile(report, 'document')
  await writeFile(pdf, 'pdf')
  assert.deepEqual(new Set(await monitor.collect()), new Set([report, pdf]))
  const ids = new Map()
  const item = await registerOutput(report, '1', ids)
  assert.equal(item.canOpen, true)
  assert.equal(item.temporary, false)
  assert.equal((await registerOutput(report, '1', ids)).id, item.id)
  await assert.rejects(registeredFile(item.id, '2'))
  await unlink(report)
  await link(pdf, report)
  await assert.rejects(registeredFile(item.id, '1'))
  const script = path.join(dir, 'script.sh')
  await writeFile(script, 'echo')
  assert.equal((await registerOutput(script, '1', ids)).canOpen, false)
})

test('group titles survive history, prefer specific titles, and fall back to filenames', () => {
  const action = parseAction('{"title":"核对设备数量与单价","tool":"office_read","arguments":{}}')
  const history = saveHistory({ started: Date.now(), events: [
    { kind: 'tool', name: action.tool, title: action.title, status: 'done', start: 0, end: 1, round: 1 },
  ] }, '42')
  const steps = restoreSteps(history)
  assert.equal(groupSummary(executionGroups(steps)[0]).title, '已核对设备数量与单价')
  steps.push({ type: 'tool', state: 'input-available', name: 'office_edit', input: '{"output":"@1/报价单.docx"}' })
  assert.equal(groupSummary(executionGroups(steps)[0]).title, '正在更新 报价单.docx')
})

test('plugin image previews use registered outputs, respect account and file lifetime', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'cognia-plugin-images-'))
  t.after(() => rm(dir, {recursive:true, force:true}))
  const images = []
  const data = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"/>').toString('base64')
  assert.equal(collectImage(images,'image/png',data),undefined)
  assert.equal(collectImage(images,'image/jpeg',Buffer.from('not an image').toString('base64')),undefined)
  const name = collectImage(images,'image/svg+xml',data)
  assert.equal(collectImage(images,'image/svg+xml',data),name)
  assert.equal(images.length,1)
  const [file] = await saveImages(dir,images,new AbortController().signal)
  const card = await registerOutput(file,'account',new Map())
  assert.equal(card.name,name)
  assert.equal(await previewImage(card.id,'account'),'data:image/svg+xml;base64,'+data)
  await assert.rejects(previewImage(card.id,'other'))
  await assert.rejects(previewImage(file,'account'))
  await unlink(file)
  await assert.rejects(previewImage(card.id,'account'),/文件不存在/)
  const hint = imageInstructions([{name:'图 1(a).png'},{name:'file.pdf'}])
  assert(hint.includes('./%E5%9B%BE%201%28a%29.png') && !hint.includes('file.pdf'))
  assert.equal(imageInstructions([{name:'file.pdf'}]),'')
})
