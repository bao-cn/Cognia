import type { ChatUsageInfo, PlanningUsage } from '../types/api'

export function emptyPlanning(): PlanningUsage {
  return { promptTokens: 0, completionTokens: 0, cacheHitTokens: 0, cacheKnown: true, estimated: false,
    summaryTokens: 0, llmRounds: 0, modelMs: 0, toolSteps: 0, toolMs: 0 }
}

function hasCache(usage: ChatUsageInfo) {
  // Older snapshots only saved the two cache counts when the provider reported them.
  return usage.cacheKnown ?? ((usage.cacheHitTokens ?? 0) + (usage.cacheMissTokens ?? 0) > 0)
}

export function addPlanningCall(plan: PlanningUsage, call: ChatUsageInfo) {
  plan.promptTokens += call.promptTokens
  plan.completionTokens += call.completionTokens
  plan.cacheKnown &&= hasCache(call)
  plan.cacheHitTokens += call.cacheHitTokens ?? 0
  plan.estimated ||= !!call.estimated
  plan.summaryTokens += call.summaryTokens ?? 0
  plan.llmRounds += call.llmRounds ?? 1
  plan.modelMs += call.modelMs ?? 0
}

export function turnMetrics(usage?: ChatUsageInfo) {
  if (!usage || !Number.isFinite(usage.promptTokens) || !Number.isFinite(usage.completionTokens)) return
  const plan = usage.planning ?? emptyPlanning()
  const input = usage.promptTokens + plan.promptTokens
  const output = usage.completionTokens + plan.completionTokens
  const summary = (usage.summaryTokens ?? 0) + plan.summaryTokens
  const hits = (usage.cacheHitTokens ?? 0) + plan.cacheHitTokens
  const known = hasCache(usage) && plan.cacheKnown && input > 0 && hits <= input
  const modelMs = usage.modelMs == null ? undefined : usage.modelMs + plan.modelMs
  return {
    input, output, summary, total: input + output + summary, estimated: usage.estimated || plan.estimated || summary > 0,
    hits: known ? hits : undefined, hitRate: known ? Math.round(hits * 100 / input) : undefined,
    calls: usage.llmRounds == null ? undefined : usage.llmRounds + plan.llmRounds,
    tools: usage.toolSteps == null ? undefined : usage.toolSteps + plan.toolSteps,
    toolMs: usage.toolMs == null ? undefined : usage.toolMs + plan.toolMs,
    modelMs, ttftMs: usage.ttftMs,
    tps: modelMs && modelMs > 0 && output > 0 ? Number((output * 1000 / modelMs).toFixed(1)) : undefined,
  }
}

export function duration(ms?: number) {
  if (ms == null) return '—'
  if (ms < 1000) return ms + ' ms'
  if (ms < 59950) return (ms / 1000).toFixed(1) + ' 秒'
  const seconds = Math.round(ms / 1000)
  return Math.floor(seconds / 60) + ' 分 ' + (seconds % 60) + ' 秒'
}
