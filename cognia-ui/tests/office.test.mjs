import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { officeRuntime } from '../electron/office.ts'
import { runNative } from '../electron/native.ts'
import { permission } from '../electron/policy.ts'

test('Office access respects the local policy', () => {
  assert.equal(permission('office_read', 'off'), 'deny')
  assert.equal(permission('office_edit', 'read'), 'deny')
  assert.equal(permission('office_read', 'read'), 'read')
  assert.equal(permission('office_edit', 'ask'), 'write')
})

const script = path.resolve(process.env.COGNIA_TEST_OFFICE_SCRIPT || 'electron/office.py')
const suiteTimeout = 480000

test('UNO handles slow startup, process exit and original bridge errors', () => {
  const { python } = officeRuntime(script)
  execFileSync(python, ['-s', '-B', '-X', 'utf8', path.resolve('tests/office-startup.py'), script],
    { timeout: 30000, stdio: 'inherit' })
})

test('UNO round trips DOCX, XLSX and PPTX on copies', { timeout: suiteTimeout }, async t => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cognia-uno-test-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { python, binary } = officeRuntime(script)
  execFileSync(python, ['-s', '-B', '-X', 'utf8', path.resolve('tests/office-fixtures.py')],
    { cwd: root, timeout: 90000, env: { ...process.env, COGNIA_SOFFICE: binary, COGNIA_TEST_OFFICE_SCRIPT: script } })
  const signal = new AbortController().signal
  const replace = { oldText: '旧标题', newText: '新标题' }
  await assert.rejects(runNative(root, 'office_edit', { path: 'sample.docx', output: '../other.docx', changes: [replace] }, signal, script), /相对路径/)
  // Each call starts a separate office process and builds a fresh profile.
  // Avoid racing three cold starts on the hosted Windows runners.
  for (const [type, change] of Object.entries({
    docx: replace, xlsx: { cell: 'A1', value: 17 }, pptx: { slide: 1, shape: 1, ...replace },
  })) {
    const source = 'sample.' + type, output = 'copy.' + type
    const before = await readFile(path.join(root, source))
    const read = file => runNative(root, 'office_read', { path: file }, signal, script)
    assert.match(await read(source), type === 'xlsx' ? /"24"/ : /旧标题/)
    await runNative(root, 'office_edit', { path: source, output, changes: [change] }, signal, script)
    const content = await read(output)
    assert.match(content, type === 'xlsx' ? /"34"/ : /新标题/)
    if (type === 'docx') {
      await runNative(root, 'office_edit', { path: source, output: 'long.docx',
        changes: [{ ...replace, newText: '起'.repeat(13000) + '文末标记' }] }, signal, script)
      const page = async params => JSON.parse(await runNative(root, 'office_read', { path: 'long.docx', ...params }, signal, script))
      const first = await page({})
      assert.equal(first.nextOffset, 12000)
      assert.match((await page({ offset: first.nextOffset })).text, /文末标记/)
      const small = await page({ pageSize: 6000 })
      assert(small.nextPageOffset > 0)
      assert.equal((await page({ pageSize: 6000, pageOffset: small.nextPageOffset })).pageOffset, small.nextPageOffset)
    }
    if (type === 'xlsx') assert.match(content, /=A1\*2/)
    assert.deepEqual(await readFile(path.join(root, source)), before)
    console.log(type, 'verified')
  }
})

test('Agent resolves bundled Python and LibreOffice aliases in the approved directory', async t => {
  const { prepareCommand, executeCommand } = await import('../electron/command.ts')
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cognia-runtime-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { python, binary } = officeRuntime(script)
  const command = await prepareCommand({ program: 'python3', args: ['-c',
    'import uno, sys; print(sys.version_info.major, uno.getComponentContext() is not None)'] }, script)
  assert.equal(command.program, python)
  const result = JSON.parse(await executeCommand(command, root, new AbortController().signal))
  assert.equal(result.exit, 0, result.stderr)
  assert.equal(result.stdout.trim(), '3 True')
  const convert = await prepareCommand({ program: 'soffice', args: ['--convert-to', 'pdf', '--outdir', '.', 'sample.txt'] }, script)
  assert.equal(convert.program, binary)
  await writeFile(path.join(root, 'sample.txt'), 'Cognia')
  const output = JSON.parse(await executeCommand(convert, root, new AbortController().signal))
  assert.equal(output.exit, 0, output.stderr || output.stdout)
  assert.equal((await readFile(path.join(root, 'sample.pdf'))).toString('ascii', 0, 4), '%PDF')
})

test('create Office documents, resume and append slides, convert, verify outputs', { timeout: suiteTimeout }, async t => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cognia-office-create-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const run = (name, args) => runNative(root, name, args, new AbortController().signal, script).then(JSON.parse)
  const create = args => run('office_create', args)
  const convert = (path, output) => run('office_convert', { path, output })
  await writeFile(path.join(root, 'icon.png'), await readFile(new URL('../public/logo.png', import.meta.url)))
  const slides = [{ title: '管理学院', layout: 'cover', subtitle: '学院简介' },
    { title: '教学方向', bullets: ['金融学', '管理学'], chart: [{ label: '课程', value: 12 }] },
    { title: '学院概况', table: [['专业', '数量'], ['管理学', '12']] }]
  const deck = { output: '学院介绍.pptx', slides, theme: { font: 'Liberation Sans', accent: '#05787D' } }
  assert.equal((await create(deck)).slides, 3)
  await assert.rejects(create(deck), /已存在/)
  const result = await run('office_edit', { path: deck.output, output: '终稿.pptx', images: ['icon.png'],
    changes: [{ appendSlide: { title: '联系我们', bullets: ['教务处'], image: 1 } }] })
  assert.equal(result.slides, 4)
  const saved = await run('office_read', { path: result.output, count: 4 })
  assert.equal(saved.total, 4)
  assert.match(JSON.stringify(saved), /教务处/)
  assert.match(JSON.stringify(saved), /金融学/)
  assert.equal((await convert(result.output, 'final.odp')).slides, 4)
  assert.equal((await convert('final.odp', 'again.pptx')).slides, 4)
  assert.equal((await create({ output: '报告.docx', title: '报告', paragraphs: ['正文', {heading:'章节',text:'内容'}] })).verified, true)
  assert.match((await run('office_read', { path: '报告.docx' })).text, /章节/)
  assert.equal((await convert('报告.docx', '报告.odt')).verified, true)
  assert.equal((await create({ output: '统计.xlsx', sheets: [{ name:'人数', rows:[['年份','人数'],['2026', 80]] },
    {name:'专业',rows:[['名称'],['管理']]}] })).sheets, 2)
  assert.equal((await convert('统计.xlsx','统计.ods')).sheets, 2)
  for (const file of ['终稿.pptx','报告.docx','统计.xlsx']) {
    const pdf = await convert(file, file + '.pdf')
    assert(pdf.verified)
    assert.equal((await readFile(path.join(root, pdf.output))).toString('ascii',0,5), '%PDF-')
  }
  await assert.rejects(convert(deck.output, 'bad.xlsx'), /同类/)
  await assert.rejects(create({ output: '../outside.pptx', slides }), /相对路径/)
  await assert.rejects(create({ output: 'bad.pptx', slides: [{ title:'不安全', image:1 }], images:['../outside.png'] }), /相对路径/)
})
