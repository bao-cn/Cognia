import type { PublicChatModel } from '@/types/api'

const presets = ['low', 'medium', 'high', 'max']
const labels = new Map(Object.entries({
  off: '关闭', none: '关闭', minimal: '极低', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最高',
}))

export function effortLevels(model: PublicChatModel) {
  if (model.reasoningLevels?.length) return model.reasoningLevels
  return model.reasoningEffort === 'minimal' ? ['minimal', ...presets] : presets
}

export function defaultEffort(model?: PublicChatModel) {
  if (!model?.thinking) return ''
  const levels = effortLevels(model)
  if (model.reasoningEffort && levels.includes(model.reasoningEffort)) return model.reasoningEffort
  return levels.includes('medium') ? 'medium' : levels[0]!
}

export const effortLabel = (id: string) => labels.get(id) ?? id
