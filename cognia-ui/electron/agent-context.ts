// Per-task only. No filesystem access, persistent transcript or cross-user state.
export function estimate(text: string) {
  const ascii = text.match(/[\x00-\x7f]/g)?.length ?? 0
  return text.length - ascii + Math.ceil(ascii / 4)
}

interface Entry {
  id: string
  full: string
  outline: string
  tokens: number
  kind: string
  tool?: string
}

// Preserve whole recent actions. Only compact in batches to avoid changing
// the cached prefix on every append. Recalling data never repeats the action.
export class TaskMemory {
  private recent: Entry[] = []
  private index: string[] = []
  private archive = new Map<string, string>()
  private archivedChars = 0
  private nextId = 0
  private tokenLimit = Infinity
  private foldedCount = 0
  private previewOnly = false
  get folded() { return this.foldedCount + Number(this.previewOnly) }

  add(meta: Record<string, unknown>, content: string, kind = 'observation', archived = content) {
    const id = 'r' + ++this.nextId
    const full = JSON.stringify({ id, ...meta, [kind]: content })
    const { tool, plan, failed, path, output } = meta
    const outline = JSON.stringify({ id, tool, plan, failed, path, output, [kind]: content.slice(0, 100), folded: true })
    this.recent.push({ id, full, outline, kind, tool: typeof tool === 'string' ? tool : undefined, tokens: estimate(full) })
    this.archive.set(id, archived)
    this.archivedChars += archived.length
    while (this.archivedChars > 4_000_000 || this.archive.size > 1000) {
      const oldest = this.archive.keys().next().value!
      this.archivedChars -= this.archive.get(oldest)!.length
      this.archive.delete(oldest)
    }
  }

  recall(args: Record<string, unknown>) {
    const value = this.archive.get(String(args.id))
    if (value === undefined) throw new Error('记录不存在或已过期')
    const offset = Number(args.offset ?? 0)
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > value.length) throw new Error('无效偏移量')
    const end = offset + Math.max(64, Math.min(2000, Math.floor(this.tokenLimit / 3)))
    return JSON.stringify({ text: value.slice(offset, end), nextOffset: end < value.length ? end : null })
  }

  observeWindow(used: number, max: number, threshold: number, sent: string) {
    const fixed = Math.max(0, used - estimate(sent))
    this.tokenLimit = Math.max(512, Math.floor(max * Math.min(0.83, threshold / 100)) - fixed)
  }

  render(chars: number) {
    if (chars < 1200) throw new Error('技能和工具说明过长，请缩短技能内容')
    this.previewOnly = false
    const join = () => [...this.index, ...this.recent.map(item => item.full)].join('\n')
    let text = join()
    if (text.length <= chars && estimate(text) <= this.tokenLimit) return text
    const target = Math.min(chars, this.tokenLimit)
    let remaining = this.recent.reduce((total, item) => total + item.tokens, 0)
    let length = text.length
    while (this.recent.length > 1 && (remaining > this.tokenLimit * 0.62 || length > chars * 0.62)) {
      const item = this.recent.shift()!
      remaining -= item.tokens
      length -= item.full.length
      this.index.push(item.outline)
      this.foldedCount++
    }
    while (this.index.length && this.index.join('\n').length > target * 0.24) this.index.shift()
    text = join()
    if (text.length <= chars && estimate(text) <= this.tokenLimit) return text
    // An individual observation can exceed a small model window. Keep a
    // structured pointer to its full data instead of sending malformed JSON.
    const last = this.recent.at(-1)
    if (!last) return ''
    this.previewOnly = true
    const content = this.archive.get(last.id) ?? ''
    let count = Math.min(content.length, Math.floor(target * 0.55))
    const preview = () => JSON.stringify({ id: last.id, tool: last.tool, folded: true,
      [last.kind]: content.slice(0, count), nextOffset: count })
    while (count && preview().length > target * 0.74) count = Math.floor(count / 2)
    return [...this.index, preview()].join('\n')
  }
}
