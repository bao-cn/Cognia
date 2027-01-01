import type { MobileRequest, MobileResponse } from '../../electron/mobile-link'
import { chatApi, type ChatAttachmentResult } from '@/api/chat'
import { savedOutputs, type Download } from '@/api/desktop-agent'
import type { ChatConversationMessage, CitationSource } from '@/types/api'
import { resourceUrl } from '@/lib/api-base'
import type { Span } from '@/lib/trace-timeline'

export function changes(events?: Span[]) {
  const writes = ['office_create', 'office_convert', 'office_edit', 'write_file', 'edit_file', 'make_directory']
  return events?.filter(e => e.kind === 'tool' && e.status === 'done' && writes.includes(e.name))
    .slice(-30).map(e => (e.title || e.name).slice(0, 160))
}

const image = /\.(png|jpe?g|webp|gif)$/i
const mime:Record<string,string> = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp', gif:'image/gif' }
type Transfer = { name: string, parts: Uint8Array<ArrayBuffer>[], size: number, file?: File }
type Source = { space: string, read: () => Promise<Uint8Array> }

// Capabilities are generated on the desktop and dropped with the pairing.
// Neither a path nor an object-store URL from the phone is ever opened.
export class MobileFiles {
  private uploads = new Map<string, Transfer>()
  private sources = new Map<string, Source>()
  private cached?: { id: string, data: Uint8Array }
  constructor(private readOutput: (id: string) => Promise<Uint8Array>) {}

  upload(msg: Extract<MobileRequest, {action:'upload'}>): MobileResponse {
    if (!/\.(pdf|docx|xlsx|pptx|txt|md|markdown|csv|json|html?|png|jpe?g|webp|gif)$/i.test(msg.name))
      return { error: '此文件格式不受支持' }
    if (msg.offset === 0) this.uploads.delete(msg.id)
    const item: Transfer = this.uploads.get(msg.id) ?? { name: msg.name, parts: [], size: 0 }
    if (item.name !== msg.name || item.size !== msg.offset || item.file) return { error: '附件传输中断，请重新上传' }
    const part = Uint8Array.from(atob(msg.data), c => c.charCodeAt(0))
    if (item.size + part.length > 10 * 1024 * 1024) return { error: '单个附件最多 10 MB' }
    if (this.uploads.size >= 6 && !this.uploads.has(msg.id)) this.uploads.delete(this.uploads.keys().next().value!)
    item.parts.push(part)
    item.size += part.length
    if (msg.last) {
      item.file = new File(item.parts, item.name, { type: mime[item.name.split('.').at(-1)!.toLowerCase()] ?? 'application/octet-stream' })
      item.parts = []
    }
    this.uploads.set(msg.id, item)
    return { offset: item.size }
  }

  async attachments(ids: string[], conversation: string | undefined, valid: () => boolean) {
    const result: ChatAttachmentResult[] = []
    for (const id of ids) {
      const file = this.uploads.get(id)?.file
      if (!file || !valid()) throw new Error('附件已失效，请重新上传')
      result.push(await chatApi.uploadAttachment(file, conversation))
    }
    return result
  }
  sent(space: string, ids: string[]) {
    return ids.map(id => {
      const file = this.uploads.get(id)!.file!
      this.uploads.delete(id)
      return this.card(crypto.randomUUID(), space, file.name, async () => new Uint8Array(await file.arrayBuffer()), file.size)
    })
  }

  private card(id: string, space: string, name: string, read: Source['read'], size?: number) {
    if (this.sources.size >= 512 && !this.sources.has(id)) this.sources.delete(this.sources.keys().next().value!)
    this.sources.set(id, { space, read })
    return { id, name, size, image: image.test(name) }
  }

  forget(space: string) {
    for (const [id, source] of this.sources) if (source.space === space) this.sources.delete(id)
    this.cached = undefined
  }

  outputs(space: string, downloads?: Download[]) {
    return downloads?.filter(f => !f.missing && !f.temporary).map(f =>
      this.card(f.id, space, f.name, () => this.readOutput(f.id), f.size))
  }

  async chunk(id: string, offset: number, visible: (space: string) => boolean) {
    const source = this.sources.get(id)
    if (!source || !visible(source.space)) return { error: '文件已失效，请重新打开对话' }
    const data = this.cached?.id === id && offset ? this.cached.data : await source.read()
    if (!visible(source.space) || offset >= data.length || data.length > 64 * 1024 * 1024) return { error: '文件不可用或大于 64 MB' }
    const end = Math.min(offset + 384 * 1024, data.length)
    this.cached = end < data.length ? { id, data } : undefined
    let raw = ''
    for (let i = offset; i < end; i += 8192) raw += String.fromCharCode(...data.subarray(i, Math.min(i + 8192, end)))
    return { data: btoa(raw), size: data.length }
  }

  async history(account: string, conversation: string, space: string, messages: ChatConversationMessage[]) {
    const recent = messages.slice(-60)
    const times = recent.map(m => m.metrics?.execution?.started).filter((t): t is number => !!t)
    const outputs = times.length ? await savedOutputs(account, conversation, times) : {}
    return recent.map(m => {
      const files = this.outputs(space, outputs[m.metrics?.execution?.started ?? 0] ?? []) ?? []
      for (const a of m.attachments ?? []) {
        if (a.type === 'IMAGE' && a.key && a.url) {
          const url = resourceUrl(a.url)
          files.push(this.card(crypto.randomUUID(), space, a.name, async () => {
            const r = await fetch(url, {credentials:'omit', redirect:'error'})
            if (!r.ok || !r.headers.get('content-type')?.startsWith('image/')) throw new Error('图片不可用')
            return new Uint8Array(await r.arrayBuffer())
          }))
        } else if (a.text) {
          files.push(this.card(crypto.randomUUID(), space, a.name + '.txt', async () => new TextEncoder().encode(a.text!)))
        }
      }
      return { role:m.role, content:m.content, messageId:String(m.id), files, changes:changes(m.metrics?.execution?.events), citations:citations(m.citations), context:m.metrics?.context }
    })
  }
}

export const citations = (sources?: CitationSource[]) => sources?.slice(0,32).map(s => ({
  index:s.index, title:(s.title || s.fileName || s.channelName || '来源 ' + s.index).slice(0,200),
  snippet:s.snippet?.slice(0,600), page:s.pageNumber, url:s.kind === 'WEB' && /^https?:\/\//i.test(s.url ?? '') ? s.url?.slice(0, 2048) : undefined,
}))
