import assert from 'node:assert/strict'
import test from 'node:test'
import { saveHistory, restoreSteps, restoreTimeline, readableError } from '../src/lib/agent-history.ts'
import { actionUpdate, failureSummary } from '../src/components/agent-steps.ts'

test('history replays user-facing actions without serializing planner output or approval details', () => {
  const span = { round: 1, start: 1, end: 2, status: 'done' }
  const trace = { started: Date.now() - 20, events: [
    { ...span, kind: 'model', name: '规划', result: 'raw-response' },
    { ...span, kind: 'approval', name: '审批', input: 'private-input', result: '拒绝' },
    { ...span, kind: 'tool', name: 'write_file', source: '整理文档', input: '{"content":"raw-data","path":"note.md"}', result: 'ok' },
    { ...span, kind: 'tool', name: 'web_search', status: 'denied', result: '用户拒绝了本次操作' },
    { ...span, kind: 'tool', name: 'run_command', status: 'failed', result: '{"exit":1,"stderr":"missing file"}' },
  ] }
  const serialized = JSON.stringify(saveHistory(trace, '411'))
  assert.doesNotMatch(serialized, /raw-response|private-input|raw-data/)
  const history = JSON.parse(serialized)
  const steps = restoreSteps(history)
  assert.deepEqual(steps.map(s => s.state), ['output-available', 'output-denied', 'output-error'])
  assert.match(steps[0].input, /note.md/)
  assert.equal(steps[0].plan, '整理文档')
  assert.match(failureSummary(steps[2]), /missing file/)
  assert.equal(restoreTimeline(history, 'task').events.length, 6)
})

test('large histories prioritize recent tool output and keep errors understandable', () => {
  const trace = { started: Date.now(), events: Array.from({ length: 600 }, (_, i) => ({
    kind: 'tool', start: i, end: i + 1, round: i, status: 'done', name: 'read_file', result: 'x'.repeat(12000),
  })) }
  const saved = saveHistory(trace, '1')
  assert.equal(saved.events.at(-1).round, 599)
  assert.equal(saved.events.length, 512)
  assert(saved.events.reduce((n, e) => n + e.result.length + e.input.length, 0) <= 131072)
  assert.match(saved.notice, /省略/)
  assert.match(readableError(new Error('Failed to fetch')), /网络/)
  assert.match(actionUpdate('calculate', '', true), /我先计算/)
  assert.equal(actionUpdate('calculate', '先检查数据', false), '先检查数据')
})

test('grouped execution preserves milestones, folds verbose historical plans and groups command results', async () => {
  const { executionGroups, groupSummary, commandPreview, finishStep } = await import('../src/components/agent-steps.ts')
  const steps = ['list_files', 'office_read', 'office_read', 'run_command', 'run_command'].map((name, i) => ({
    type: 'tool', state: 'output-available', name, plan: i % 3 === 0 ? 'update ' + i : '',
  }))
  const groups = executionGroups(steps)
  assert.deepEqual(groups.map(g => g.update), ['update 0', 'update 3'])
  assert.equal(groupSummary(groups[1]).title, '已执行 2 条命令')
  assert.deepEqual(groups.flatMap(g => g.steps), steps)
  assert.equal(executionGroups(steps.map(s => ({ ...s, plan: 'old plan' }))).filter(g => g.update).length, 1)
  // A shift from reading to commands without a new briefing stays in the same group.
  const single = executionGroups(steps.map((s, i) => ({ ...s, plan: i ? '' : 'opening' })))
  assert.equal(single.length, 1)
  assert.equal(single[0].steps.length, 5)
  const command = steps[3]
  command.input = JSON.stringify({ program: 'python3', args: ['my script.py'] })
  finishStep(command, JSON.stringify({exit: 1, stderr: 'not found'}))
  assert.equal(command.exit, 1)
  assert.equal(command.output, 'not found')
  assert.equal(commandPreview(command), '$ python3 "my script.py"')
})
