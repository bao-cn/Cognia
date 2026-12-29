import assert from 'node:assert/strict'
import test from 'node:test'
import { addPlanningCall, duration, emptyPlanning, turnMetrics } from '../src/lib/chat-metrics.ts'

test('planning, web tools and compression are counted once and use weighted rates', () => {
  const planning = emptyPlanning()
  addPlanningCall(planning, { promptTokens: 100, completionTokens: 20, cacheHitTokens: 100,
    cacheKnown: true, modelMs: 2000, summaryTokens: 30 })
  addPlanningCall(planning, { promptTokens: 200, completionTokens: 50, cacheHitTokens: 100,
    cacheKnown: true, modelMs: 1000 })
  planning.toolMs = 5500
  planning.toolSteps = 2
  const usage = { planning, promptTokens: 700, completionTokens: 130, cacheHitTokens: 100,
    cacheKnown: true, modelMs: 1000, toolMs: 500, llmRounds: 2, toolSteps: 1, ttftMs: 50 }
  assert.deepEqual(turnMetrics(usage), { input: 1000, output: 200, total: 1230, summary: 30,
    estimated: true, calls: 4, hits: 300, hitRate: 30, modelMs: 4000, toolMs: 6000,
    tools: 3, tps: 50, ttftMs: 50 })
  assert.deepEqual(turnMetrics(JSON.parse(JSON.stringify(usage))), turnMetrics(usage))
})

test('historical and partial counters do not invent a cache rate or speed', () => {
  assert.equal(turnMetrics(undefined), undefined)
  const old = { promptTokens: 500, completionTokens: 30, cacheHitTokens: 100, cacheMissTokens: 400 }
  assert.equal(turnMetrics(old).hitRate, 20)
  assert.equal(turnMetrics(old).tps, undefined)
  const planning = emptyPlanning()
  addPlanningCall(planning, { promptTokens: 250, completionTokens: 10, cacheKnown: false })
  assert.equal(turnMetrics({ ...old, planning }).hitRate, undefined)
  const legacy = turnMetrics({ promptTokens: 45, completionTokens: 5, estimated: true, legacy: true })
  assert.equal(legacy.total, 50)
  assert.equal(legacy.hitRate, undefined)
  assert.equal(legacy.modelMs, undefined)
  assert.equal(duration(0), '0 ms')
  assert.equal(duration(119990), '2 分 0 秒')
  assert.equal(duration(), '—')
})
