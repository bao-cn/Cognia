import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, symlink, link } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { rendererTrust } from '../electron/renderer-trust.ts'
import { react } from '../electron/agent.ts'
import { runNative, calculate } from '../electron/native.ts'

test('uncommitted frames fail closed during desktop startup', () => {
  const entry = path.resolve('dist/index.html')
  const file = pathToFileURL(entry).href
  const local = rendererTrust(entry)
  const dev = rendererTrust(entry, 'http://localhost:5173/')
  for (const url of ['', 'invalid', 'about:blank', 'http://localhost:8080/api/v1/', file + '.other']) {
    assert.equal(dev(url), false)
    assert.equal(local(url), false)
  }
  assert.equal(dev('http://localhost:5173/#/chat'), true)
  assert.equal(dev(file), false)
  assert.equal(local(file + '#/chat'), true)
  assert.equal(local('http://localhost:5173/'), false)
})

test('arithmetic parser handles precedence, invalid input and finite results', () => {
  assert.equal(calculate('-(2+3) * 2^3 + 7 % 2'), '-39')
  assert.equal(calculate('2^3^2'), '512')
  for (const input of ['1/0', 'process.exit()', '2 +', '(1', '1e500']) assert.throws(() => calculate(input))
})

test('native file lifecycle, workspace boundary, command and cancellation', async t => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cognia-native-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const controller = new AbortController()
  const run = (name, args) => runNative(root, name, args, controller.signal)
  await run('make_directory', { path: 'dir' })
  const file = { path: 'dir/test.txt' }
  await run('write_file', { ...file, content: 'abc abc\nhello' })
  await assert.rejects(run('edit_file', { ...file, oldText: 'abc', newText: 'x' }))
  await run('edit_file', { ...file, oldText: 'hello', newText: '你好' })
  assert.equal(await run('read_file', file), 'abc abc\n你好')
  assert.equal(await run('search_text', { ...file, query: '你好' }), '2: 你好')
  assert.equal(JSON.parse(await run('file_info', file)).bytes, 14)
  assert.equal(JSON.parse(await run('list_directory', {}))[0].type, 'directory')
  assert.equal(JSON.parse(await run('list_files', { path: 'dir' }))[0].name, 'test.txt')
  await assert.rejects(run('read_file', { path: '../outside' }))
  await assert.rejects(run('write_file', { path: path.join(root, 'absolute'), content: 'no' }))
  await symlink(tmpdir(), path.join(root, 'linked'), 'junction')
  await assert.rejects(run('write_file', { path: 'linked/bad', content: 'no' }))
  await link(path.join(root, file.path), path.join(root, 'hard'))
  await assert.rejects(run('read_file', { path: 'hard' }))
  const cmd = await run('run_command', { program: process.execPath, args: ['--version'] })
  assert.equal(JSON.parse(cmd).stdout.trim(), process.version)
  controller.abort()
  await assert.rejects(run('list_files', {}))
})

test('single-agent loop observes results, invokes advertised tools only and stops on repeats', async () => {
  const events = []
  const actions = [
    { tool: 'calculate', arguments: { expression: '1+2' } },
    // A successful call, its duplicate and both default correction attempts.
    ...Array.from({ length: 4 }, () => ({ tool: 'rag_retrieve', arguments: { query: 'three' } })),
  ]
  const hooks = {
    infer: async context => {
      if (actions.length === 4) assert.match(context, /"observation":"3"/)
      return JSON.stringify(actions.shift())
    },
    remote: async () => 'result',
    report: event => events.push(event),
    cancelled: () => false,
  }
  const result = await react([{ function: { name: 'rag_retrieve' } }], hooks, async (_, args) => calculate(args.expression))
  assert.match(result, /result/)
  assert.equal(actions.length, 0)
  assert.equal(events.length, 4)
  await assert.rejects(react([], { ...hooks, infer: async () => '{"tool":"spawn_agent"}' }, async () => ''))
  let count = 0
  await react([], { ...hooks, infer: async () => JSON.stringify({ tool: 'calculate', arguments: { expression: String(++count) } }) }, async () => '1', 'ask', {allowed: ['calculate'], agent: {maxSteps: 13}})
  assert.equal(count, 13)
})

test('cancellation during inference prevents tool execution, denial stops the loop', async () => {
  let cancelled = false
  const hooks = {
    infer: async () => {
      cancelled = true
      return '{"tool":"write_file","arguments":{"path":"test","content":"hello"}}'
    },
    remote: async () => assert.fail(),
    cancelled: () => cancelled,
    report: () => {},
  }
  await assert.rejects(react([], hooks, async () => assert.fail()), /已停止/)
  let calls = 0
  const result = await react([], { ...hooks, cancelled: () => false }, async () => {
    calls++
    return '用户拒绝了本次操作'
  })
  assert.equal(calls, 1)
  assert.match(result, /拒绝/)
})

test('read-only and disabled policies deny tools before dispatch', async () => {
  const { permission } = await import('../electron/policy.ts')
  assert.equal(permission('run_command', 'ask'), 'command')
  assert.equal(permission('read_file', 'read'), 'read')
  assert.equal(permission('read_file', 'off'), 'deny')
  assert.equal(permission('calculate', 'off'), 'free')
  for (const tool of ['run_command', 'make_directory', 'write_file', 'edit_file']) {
    assert.equal(permission(tool, 'read'), 'deny')
    const hooks = {
      cancelled: () => false,
      infer: async prompt => {
        assert(!prompt.includes(tool))
        return JSON.stringify({ tool, arguments: {} })
      },
      report: () => assert.fail(),
    }
    await assert.rejects(react([], hooks, async () => assert.fail(), 'read'), /未开放/)
  }
})

test('guidance during inference invalidates the stale action and changes the next step', async () => {
  const pending = []
  let rounds = 0
  const hooks = {
    cancelled: () => false, takeGuidance: () => pending.splice(0), report: () => {},
    infer: async context => {
      if (rounds++ === 0) {
        pending.push('不用写文件', '只回答问题')
        return '{"tool":"write_file","arguments":{"path":"test","content":"bad"}}'
      }
      assert.match(context, /不用写文件.*只回答问题/)
      return '{"tool":"finish"}'
    },
  }
  await react([], hooks, async () => assert.fail('stale action executed'))
  assert.equal(rounds, 2)
})

test('images respect configured API prefix and packaged asset base', async () => {
  const { resolveResourceUrl } = await import('../src/lib/resource-url.ts')
  const api = 'https://host.example/prefix/api/v1/'
  const image = '/api/v1/storage/avatar/2114256826568491009?v=1797233964254'
  assert.equal(resolveResourceUrl(image, api, './'), 'https://host.example/prefix' + image)
  assert.equal(resolveResourceUrl(image, '/api/v1', '/'), image)
  assert.equal(resolveResourceUrl('/avaters/a.png', api, './'), './avaters/a.png')
  assert.equal(resolveResourceUrl('/logo.png', api, './'), './logo.png')
  for (const value of ['blob:temporary', 'data:image/png;base64,abc', 'https://static.example/img'])
    assert.equal(resolveResourceUrl(value, api, './'), value)
})

test('console tool policy intersects local access and separates planning and answer prompts', async () => {
  const policy = { allowed: ['read_file', 'run_command'], plan: '研究策略测试', answer: '答复策略测试' }
  const hooks = {
    cancelled: () => false, report: () => assert.fail(),
    infer: async context => {
      assert.match(context, /研究策略测试/)
      assert.doesNotMatch(context, /答复策略测试|run_command|calculate/)
      assert.match(context, /read_file/)
      return '{"tool":"finish"}'
    },
  }
  const result = await react([], hooks, async () => assert.fail(), 'read', policy)
  assert.match(result, /答复策略测试/)
  assert.doesNotMatch(result, /研究策略测试/)
  hooks.infer = async () => '{"tool":"calculate","arguments":{"expression":"1+1"}}'
  await assert.rejects(react([], hooks, async () => assert.fail(), 'ask', policy), /未开放/)
})

test('workspaces pin the default, isolate permissions and retain custom and legacy folders', async t => {
  const { workspaceState } = await import('../electron/workspace-state.ts')
  const { writeFile, realpath } = await import('node:fs/promises')
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cognia-spaces-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = path.join(root, 'account')
  const picked = new Map([['one', root], ['two', dir]])
  const run = action => workspaceState(dir, action, picked)
  const original = await run('get')
  await writeFile(path.join(dir, 'settings.json'), JSON.stringify({ path: root, access: 'read' }))
  assert.deepEqual((await run('get')).roots, [root])
  const created = await run({ create: '论文', folders: ['one', 'two', 'one'] })
  assert.equal(created.id, 'legacy')
  assert.equal((await run('get')).id, 'legacy')
  const custom = await run({ select: created.entries.at(-1).id })
  assert.deepEqual(custom.roots, [root, dir])
  assert.equal(custom.entries.length, 3)
  assert.deepEqual(custom.entries[0].roots, original.roots)
  assert.equal(custom.access, 'read')
  await run('off')
  assert.equal((await run('reset')).access, 'read')
  assert.equal((await run('get')).isDefault, true)
  assert.equal((await run({ select: custom.id })).access, 'off')
  assert.equal((await run('get')).name, '论文')
  await assert.rejects(run({ select: '/tmp' }), /不存在/)
  await assert.rejects(run({ create: ' 论文 ', folders: ['one'] }), /已存在/)
  await assert.rejects(run({ create: '', folders: ['one'] }), /名称/)
  await assert.rejects(run({ create: '假路径', folders: ['/tmp'] }), /有效/)
  await assert.rejects(run({ create: '空列表', folders: [] }), /至少/)
  await assert.rejects(run({ remove: 'default' }), /默认/)
  const renamed = await run({ rename: custom.id, name: '报告' })
  assert.equal(renamed.id, custom.id)
  assert.equal(renamed.name, '报告')
  assert.deepEqual(renamed.roots, custom.roots)
  assert((await run({ remove: custom.id })).isDefault)
  assert.equal((await run('get')).entries.length, 2)
  assert.equal(await realpath(dir), dir)
})

test('all selected roots and Office destinations are checked independently', async () => {
  const { scopeAction } = await import('../electron/scope.ts')
  const first = path.resolve('one')
  const second = path.resolve('two')
  const scope = (file, output) => scopeAction([first, second], output ? 'office_edit' : 'read_file', { path: file, output })
  assert.equal(scope('@2/data.txt').root, second)
  assert.equal(scope('../two/data.txt').external, false)
  assert.equal(scope(path.join(second, 'a')).external, false)
  assert.equal(scope(path.join(first + '-other', 'a')).external, true)
  assert.equal(scope('../outside').external, true)
  assert.equal(scope('@1/input.docx', '@2/output.docx').outputRoot, second)
  assert.equal(scope('@1/input.docx', '../output.docx').external, true)
  assert.throws(() => scope('@9/input.docx'), /编号/)
})

test('home workspace uses independent settings and local Markdown ignores links and invalid files', async t => {
  const { workspaceState } = await import('../electron/workspace-state.ts')
  const { localSkills } = await import('../electron/local-files.ts')
  const { mkdir, writeFile, realpath } = await import('node:fs/promises')
  const home = await realpath(await mkdtemp(path.join(tmpdir(), 'cognia-home-')))
  t.after(() => rm(home, { recursive: true, force: true }))
  const dir = path.join(home, '.cognia')
  const root = path.join(dir, 'workspace')
  const config = path.join(home, 'account')
  await workspaceState(config, 'read', new Map(), root)
  const space = await workspaceState(config, 'get', new Map(), root)
  assert.deepEqual(space.roots, [root])
  assert.equal(space.access, 'read')
  assert.deepEqual(await localSkills(home), [])
  const skills = path.join(dir, 'skills')
  await mkdir(path.join(skills, 'test'))
  await writeFile(path.join(skills, 'test', 'SKILL.md'), '---\r\nname: "Review"\r\ndescription: Proofread\r\n---\r\nCheck facts.')
  await writeFile(path.join(skills, 'Other.md'), 'Another skill')
  await writeFile(path.join(skills, 'huge.md'), 'a'.repeat(12001))
  await writeFile(path.join(skills, 'bad.md'), Buffer.from([0xff]))
  await link(path.join(config, 'settings.json'), path.join(skills, 'linked.md'))
  if (process.platform !== 'win32') await symlink(path.join(skills, 'Other.md'), path.join(skills, 'symlink.md'))
  const list = await localSkills(home)
  assert.deepEqual(list.map(skill => skill.name), ['Other', 'Review'])
  assert.equal(list[1].instructions, 'Check facts.')
  assert.equal(list[1].description, 'Proofread')
  assert(list.every(skill => skill.local && !skill.isPublic && !skill.canEdit))
})

test('temporary conversations reuse their folder and export only registered files', async t => {
  const { temporaryFolder, registerDownload, downloadData, cleanupResearch } = await import('../electron/local-files.ts')
  const { writeFile, stat } = await import('node:fs/promises')
  const root = await temporaryFolder(tmpdir(), 'one')
  const other = await temporaryFolder(tmpdir(), 'two')
  t.after(cleanupResearch)
  assert.notEqual(root, other)
  assert.equal(await temporaryFolder(tmpdir(), 'one'), root)
  const file = path.join(root, 'note.txt')
  await writeFile(file, 'result')
  assert.equal(registerDownload(root, path.join(other, 'note.txt'), '1'), undefined)
  assert.equal(registerDownload(root, path.join(root, 'scratch', 'part'), '1'), undefined)
  const { id } = registerDownload(root, file, '1')
  await assert.rejects(downloadData(id, '2'))
  assert.equal((await downloadData(id, '1')).data.toString(), 'result')
  await link(file, path.join(other, 'linked'))
  await assert.rejects(downloadData(id, '1'))
  cleanupResearch()
  await assert.rejects(stat(root))
  await assert.rejects(downloadData(id, '1'))
})

test('trace distinguishes a refusal, a nonzero exit and a completed step, with separate inputs and plans', async () => {
  const { finishStep, toolTitle } = await import('../src/components/agent-steps.ts')
  const step = { type: 'tool', name: 'run_command', input: '{"program":"node","args":["--version"]}' }
  assert.match(toolTitle(step), /node --version/)
  finishStep(step, '用户拒绝了本次操作')
  assert.equal(step.state, 'output-denied')
  finishStep(step, '{"exit":1,"stderr":"missing input"}')
  assert.equal(step.state, 'output-error')
  assert.match(step.output, /missing input/)
  finishStep(step, '{"exit":0,"stdout":"v24"}')
  assert.equal(step.state, 'output-available')
  const events = []
  const actions = [{ plan: '计算总和', tool: 'calculate', arguments: { expression: '1+2' } }, { tool: 'finish' }]
  await react([], {
    cancelled: () => false, report: event => events.push(event),
    infer: async () => JSON.stringify(actions.shift()), remote: async () => assert.fail(),
  }, async () => '3')
  assert.equal(events[0].plan, '计算总和')
  assert.deepEqual(JSON.parse(events[0].arguments), { expression: '1+2' })
  assert.equal(events[1].id, events[0].id)
  assert.equal(events[1].output, '3')
})

test('approvals intersect the site ceiling, external access, command and web risk', async () => {
  const { restrictMode, approvalReason, webApprovalReason } = await import('../electron/policy.ts')
  assert.equal(restrictMode('full', 'auto'), 'auto')
  assert.equal(restrictMode('full', undefined), 'ask')
  assert.equal(restrictMode('invalid', 'full'), 'ask')
  assert.equal(approvalReason('ask', 'read_file', false), '')
  assert(approvalReason('ask', 'office_edit', false))
  assert.equal(approvalReason('auto', 'office_edit', false), '')
  assert(approvalReason('auto', 'office_edit', true))
  assert(approvalReason('auto', 'run_command', false))
  assert.equal(approvalReason('full', 'run_command', false), '')
  assert(webApprovalReason('ask', false, 'web_search'))
  assert.equal(webApprovalReason('auto', false, 'web_search'), '')
  assert(webApprovalReason('auto', true, 'web_search'))
  assert(webApprovalReason('auto', false, 'web_fetch'))
})

test('large files are filtered and sliced locally, including cross-buffer matches', async t => {
  const { writeFile } = await import('node:fs/promises')
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'cognia-scan-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const signal = new AbortController().signal
  const content = 'a'.repeat(65533) + '跨块匹配\n' + 'b'.repeat(2200000) + '\n最后一行'
  await writeFile(path.join(root, 'large'), content)
  const run = (name, args) => runNative(root, name, { path: 'large', ...args }, signal)
  assert.match(await run('search_text', { query: '跨块匹配' }), /1: .*跨块匹配/)
  assert.equal(await run('search_text', { query: '最后' }), '3: 最后一行')
  assert.equal(await run('search_text', { query: '最后', startLine: 4 }), '无匹配行')
  assert.match(await run('read_file'), /nextOffset=5800/)
  assert.equal(await run('read_file', { offset: content.length - 4 }), '最后一行')
  await assert.rejects(run('edit_file', { oldText: '最后一行', newText: '' }), /2 MiB/)
})

test('planning preserves the prefix, folds observations in batches and can recall old data', async () => {
  const prompts = [], updates = []
  let invoked = 0
  const hooks = {
    cancelled: () => false, progress: p => updates.push(p), report: () => {},
    infer: async (prompt, options) => {
      prompts.push(prompt)
      const n = prompts.length
      assert(prompt.length <= 48000)
      assert.equal(options.outputLimit, 2048)
      assert.equal(options.allowContextSummary, n <= 6)
      const action = n <= 6 ? { tool: 'read_file', arguments: { path: 'file' + n } }
        : n === 7 ? { tool: 'recall_observation', arguments: { id: 'r1', offset: 1000 } } : { tool: 'finish' }
      return { text: JSON.stringify(action), maxTokens: 16000, compressionThreshold: 60, promptTokens: 2500 + (n - 1) * 300 }
    },
  }
  const answer = await react([], hooks, async () => 'start' + ++invoked + 'x'.repeat(1100) + 'recalled' + invoked + '文'.repeat(3200),
    'ask', { allowed: ['read_file'], agent: { maxSteps: 9, maxOutputTokens: 2048 } })
  assert(prompts[2].startsWith(prompts[1].split('\nChoose one action')[0]))
  assert(updates.at(-1).folded > 0)
  assert.equal(invoked, 6)
  assert.match(prompts[6], /file6/)
  assert.match(answer, /recalled1/)
})

test('zero planning budget keeps counting tokens and respects output and tool limits', async () => {
  const events = []
  let calls = 0
  await react([], {
    cancelled: () => false, report() {}, progress: p => events.push(p),
    infer: async (_, options) => {
      assert.equal(options.outputLimit, 2048)
      return { text: '{"tool":"read_file","arguments":{"path":"' + calls + '"}}', promptTokens: 300000 }
    },
  }, async () => { calls++; return 'ok' }, 'ask', {
    allowed: ['read_file'], agent: { tokenBudget: 0, maxOutputTokens: 2048, maxTools: 2 },
  })
  assert.equal(calls, 2)
  assert.ok(events.at(-1).tokens >= 600000)
  assert.match(events.at(-1).notice, /工具调用上限/)
})

test('retry, tool and token limits stop before another action, without replaying writes', async () => {
  const events = []
  let n = 0, writes = 0
  const hooks = { cancelled: () => false, progress: p => events.push(p), report: () => {},
    infer: async () => n++ < 1 ? '{' : JSON.stringify({ tool: 'write_file', arguments: { path: String(n) } }) }
  const execute = async () => { writes++; return 'ok' }
  const run = agent => react([], hooks, execute, 'ask', { allowed: ['write_file'], agent })
  await run({ maxRetries: 1, maxTools: 1 })
  assert.equal(writes, 1)
  assert.equal(n, 2)
  assert.match(events.at(-1).notice, /工具调用上限/)
  n = 0
  assert.match(await run({ maxRetries: 0 }), /Tool use stopped/)
  assert.equal(writes, 1)
  await run({ maxPerTool: 1 })
  assert.equal(writes, 2)
  assert.match(events.at(-1).notice, /单工具/)
  hooks.infer = async () => ({ text: '{"tool":"write_file"}', promptTokens: 4096 })
  await run({ tokenBudget: 4096 })
  assert.match(events.at(-1).notice, /预算/)
  assert.equal(writes, 2)
})

test('historical server traces retain time offsets and range overlap', async () => {
  const { fromServer, within } = await import('../src/lib/trace-timeline.ts')
  const trace = fromServer({ stages: [{ name: 'llm.round0', startMs: 20, durationMs: 130, status: 'SUCCESS' }],
    tools: { calls: [{ round: 0, name: 'web_search', durationMs: 50 }, { round: 0, name: 'web_fetch', startMs: 220, durationMs: 70 }] } }, 'question', 300)
  assert.deepEqual(trace.events.map(e => e.start), [0, 20, 150, 220])
  assert.deepEqual(trace.events.filter(e => within(e, 140, 180)).map(e => e.kind), ['model', 'tool'])
})

test('privileged commands need separate approval even with full access', async () => {
  const { prepareCommand } = await import('../electron/command.ts')
  const { permission, approvalReason } = await import('../electron/policy.ts')
  const command = await prepareCommand({ program: 'sudo', args: ['--', process.execPath, '--version'] })
  assert.deepEqual(command, { program: process.execPath, args: ['--version'], elevated: true })
  for (const mode of ['ask', 'auto', 'full'])
    assert.match(approvalReason(mode, 'run_command', false, true), /管理员/)
  for (const policy of ['off', 'read']) assert.equal(permission('run_command', policy), 'deny')
  for (const input of [
    { program: 'sudo', args: ['-S', 'echo'] },
    { program: 'pkexec', args: ['sudo', 'echo'] },
    { program: 'su', args: ['root'] },
    { program: './relative', elevated: true },
    { program: process.execPath, elevated: 'false' },
    { program: process.execPath, args: ['\0'] },
  ]) await assert.rejects(prepareCommand(input))
  await assert.rejects(runNative(process.cwd(), 'run_command', command, new AbortController().signal), /批准/)
})

test('native system launchers keep user data out of the scripts', async () => {
  const { invocation, commandResult } = await import('../electron/command.ts')
  const args = ['two words', "a'b", 'a"b', 'end\\', '', '$value']
  const command = { program: '/usr/bin/echo', args, elevated: true }
  const cwd = "/home/name's project"
  const linux = invocation(command, cwd, 'linux')
  assert.equal(linux.executable, '/usr/bin/pkexec')
  assert.deepEqual(linux.argv, ['--disable-internal-agent', '--keep-cwd', command.program, ...args])
  assert.equal(linux.cwd, cwd)
  const mac = invocation(command, cwd, 'darwin')
  assert.equal(mac.executable, '/usr/bin/osascript')
  assert.match(mac.argv[1], /with administrator privileges/)
  assert(!mac.argv[1].includes(cwd))
  assert.deepEqual(mac.argv.slice(2), [cwd, command.program, ...args])
  const program = 'C:\\Program Files\\Cognia\\example.exe'
  const windows = invocation({ ...command, program }, cwd, 'win32', 'C:\\Windows\\System32')
  assert.match(windows.argv.at(-1), /Verb = 'runas'/)
  assert(!windows.argv.join('').includes('$value'))
  assert.deepEqual(JSON.parse(windows.stdin), { program, cwd, arguments: '"two words" "a\'b" "a\\"b" "end\\\\" "" "$value"' })
  for (const [platform, code] of [['linux', 126], ['darwin', 1], ['win32', 1223]])
    assert.equal(commandResult(true, code, '', 'Cancelled (-128)', platform), '系统授权已取消')
  assert.equal(JSON.parse(commandResult(false, 126, '', '', 'linux')).exit, 126)
  assert.match(JSON.parse(commandResult(true, 'ENOENT', '', '', 'linux')).error, /polkit/)
  assert.equal(JSON.parse(commandResult(true, 0, 'ok', '', 'linux')).stdout, 'ok')
})

test('cancelling OS authentication stops the loop without replaying a command', async () => {
  let attempts = 0
  const result = await react([], {
    cancelled: () => false,
    infer: async () => {
      attempts++
      return JSON.stringify({ tool: 'run_command', arguments: { program: 'whoami', elevated: true, args: [] } })
    },
    report: () => {},
  }, async () => '系统授权已取消', 'ask', { allowed: ['run_command'], agent: { maxSteps: 3 } })
  assert.equal(attempts, 1)
  assert.match(result, /系统授权已取消/)
})

test('planner accepts one complete action, rejects prose, partial objects and mixed actions', async () => {
  const { parseAction } = await import('../electron/agent-action.ts')
  const action = { plan: '计算', tool: 'calculate', arguments: { expression: '1+2' } }
  const json = JSON.stringify(action)
  assert.deepEqual(parseAction(json), action)
  assert.deepEqual(parseAction(JSON.stringify(json)), action)
  assert.deepEqual(parseAction('<think>...</think>\n```json\n' + json + '\n```'), action)
  assert.deepEqual(parseAction(JSON.stringify({ plan: action.plan, action: action.tool, action_input: action.arguments })), action)
  assert.deepEqual(parseAction(JSON.stringify({ plan: action.plan, tool_calls: [
    { function: { name: action.tool, arguments: JSON.stringify(action.arguments) } },
  ] })), action)
  for (const bad of [json.slice(0, -1), 'example: ' + json, json + json, '[{}]', 'null',
    '{"name":"write_file","tool":"calculate"}', '{"tool":"calculate","arguments":"{"}',
    '{"tool_calls":[{},{}]}']) assert.equal(parseAction(bad), undefined)
})

test('a non-action reply falls back to a final answer without executing examples or replaying a tool', async () => {
  let attempts = 0, calls = 0
  const updates = []
  const context = await react([], {
    cancelled: () => false, report: () => {}, progress: p => updates.push(p),
    infer: async () => ++attempts === 1
      ? '{"tool":"calculate","args":{"expression":"3+4"}}'
      : '例子 {"tool":"write_file","arguments":{}}',
  }, async () => { calls++; return '7' }, 'ask', { allowed: ['write_file', 'calculate'], agent: { maxRetries: 1 } })
  assert.equal(attempts, 3)
  assert.equal(calls, 1)
  assert.match(context, /"observation":"7"/)
  assert.match(context, /Tool use stopped/)
  assert.match(updates.at(-1).notice, /已有信息/)
})

test('inline references retain their UTF-16 offsets during trimming and plain text editing', async () => {
  const { commandAt, splitDraft, trimDraft } = await import('../src/lib/inline-skills.ts')
  assert.equal(commandAt('我先/校对'), '/校对')
  assert.equal(commandAt('前文\uFFFC/格式'), '/格式')
  assert.equal(commandAt('https://example.com/a'), undefined)
  const draft = trimDraft({ text: '  📄/校对后/格式  ', skills: [
    { id: '1', name: '校对', start: 4 }, { id: '2', name: '格式', start: 8 },
  ] })
  assert.deepEqual(splitDraft(draft.text, draft.skills), ['📄', draft.skills[0], '后', draft.skills[1]])
  assert.deepEqual(splitDraft('普通文字/校对'), ['普通文字/校对'])
})

test('multiline scripts survive JSON formatting without guessing missing code', async () => {
  const { parseAction } = await import('../electron/agent-action.ts')
  const script = "print('a,}')\nprint(\"b\")\n\t# path"
  const malformed = '{"tool":"write_file","arguments":{"path":"test.py","content":' +
    JSON.stringify(script).replaceAll('\\n', '\n').replaceAll('\\t', '\t') + ',},}'
  assert.equal(parseAction(malformed).arguments.content, script)
  assert.deepEqual(parseAction(JSON.stringify({ tool: 'write_file', input: {
    path: 'test.py', lines: script.split('\n'),
  } })).arguments, { path: 'test.py', content: script })
  for (const bad of [malformed.slice(0, -2), malformed + malformed,
    '{"tool":"write_file","arguments":{"content":"x","lines":["y"]}}',
    '{"tool":"run_command","args":{"program":"echo","args":[,]}}',
    '{"tool":"read_file","arguments":{},"input":{"path":"bad"}}'])
    assert.equal(parseAction(bad), undefined)
})

test('planning retries discard truncated actions and keep corrections out of observations', async () => {
  const prompts = [], executed = []
  const responses = [
    { truncated: true, text: '{"tool":"write_file","arguments":{"path":"discard.py","content":"bad"}}' },
    '{"tool":"write_file","arguments":{"path":"ok.py","lines":["one","two"]}}',
    '{"tool":"finish"}',
  ]
  const answer = await react([], {
    cancelled: () => false, report: () => {},
    infer: async prompt => { prompts.push(prompt); return responses.shift() },
  }, async (name, args) => { executed.push({name, args}); return 'saved' })
  assert.deepEqual(executed, [{name: 'write_file', args: {path: 'ok.py', content: 'one\ntwo'}}])
  assert.match(prompts[1], /Output cut off/)
  assert.doesNotMatch(prompts[1], /discard.py/)
  assert.doesNotMatch(prompts[2] + answer, /Output cut off|discard.py/)
})

test('only the opening and distinct, spaced milestones are announced, even with old verbose prompts', async () => {
  const events = []
  let i = 0
  await react([], {
    cancelled: () => false, report: e => events.push(e),
    infer: async () => ++i > 10 ? '{"tool":"finish"}' : JSON.stringify({
      tool: 'read_file', arguments: { path: 'item-' + i }, plan: 'next ' + i,
      milestone: i <= 7 ? 'source verified' : 'report ready',
    }),
  }, async () => 'ok')
  assert.deepEqual(events.filter(e => e.plan).map(e => e.plan), ['next 1', 'source verified', 'report ready'])
  assert.equal(events.filter(e => e.status === 'done').length, 10)
})
