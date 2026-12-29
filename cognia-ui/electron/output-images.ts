import { imageLimit as limit, imagesPerCall, isOutputImage } from '../src/lib/output-image.ts'
import { randomUUID } from 'node:crypto'
import { realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { trackWriter } from './command-outputs.ts'
import { downloadData, registeredFile } from './local-files.ts'

export type PluginImage = { name: string, data: Buffer }

function imageType(data: Buffer) {
  const head = data.subarray(0, 32).toString('latin1')
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'png'
  if (head.startsWith('\xff\xd8\xff')) return 'jpeg'
  if (/^GIF8[79]a/.test(head)) return 'gif'
  if (head.startsWith('RIFF') && head.slice(8,12) === 'WEBP') return 'webp'
  if (head.startsWith('BM')) return 'bmp'
  if (/^....ftypavi[fs]/s.test(head)) return 'avif'
  const xml = data.subarray(0,4096).toString().replace(/<!--[\s\S]*?-->/g, '')
  if (/^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(xml)) return 'svg+xml'
}

export function collectImage(images: PluginImage[], mime: string, encoded: string) {
  if (encoded.length > Math.ceil(limit/3)*4) return
  const data = Buffer.from(encoded, 'base64')
  const existing = images.find(item => item.data.equals(data))
  if (existing) return existing.name
  if (images.length >= imagesPerCall || !data.length || images.reduce((sum, item) => sum + item.data.length, data.length) > limit) return
  const type = imageType(data)
  if (!type || (mime && mime.toLowerCase().split(';')[0]!.replace('image/jpg','image/jpeg') !== 'image/' + type)) return
  const ext = type === 'svg+xml' ? 'svg' : type === 'jpeg' ? 'jpg' : type
  const image = { name: 'image-' + randomUUID().slice(0, 12) + '.' + ext, data }
  images.push(image)
  return image.name
}

// Only binary attachments get saved. Plugin-provided paths and URIs are never opened.
export async function saveImages(root: string, images: PluginImage[], signal: AbortSignal) {
  if (await realpath(root) !== root) throw new Error('工作目录已更改')
  const writer = trackWriter(root)
  try {
    const paths: string[] = []
    for (const {name,data} of images) {
      signal.throwIfAborted()
      const file = path.join(root,name)
      if (path.dirname(file) !== root) throw new Error('图片文件名无效')
      await writeFile(file,data,{flag:'wx',mode:0o600})
      paths.push(file)
    }
    return paths
  } finally { writer.close() }
}

export async function previewImage(id: string, account: string) {
  const {file,size} = await registeredFile(id,account)
  if (!isOutputImage(file) || size > limit) throw new Error('图片格式或大小不支持预览')
  const {data} = await downloadData(id,account)
  const type = imageType(data)
  if (!type || data.length > limit) throw new Error('图片数据无效')
  return 'data:image/' + type + ';base64,' + data.toString('base64')
}
