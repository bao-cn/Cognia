import path from 'node:path'
import type { Args, NativeName } from './agent.ts'

function locate(roots: string[], value: unknown) {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(value))
    throw new Error('路径无效')
  const alias = value.match(/^@(\d+)(?:[\\/]|$)/)
  const base = roots[alias ? Number(alias[1]) - 1 : 0]
  if (!base) throw new Error('文件夹编号无效')
  const input = alias ? value.slice(alias[0].length) : value
  const absolute = path.resolve(base, input)
  if (process.platform === 'win32' && (/^\\\\/.test(absolute) || absolute.slice(2).includes(':')))
    throw new Error('不支持网络路径、设备路径或数据流')
  const within = roots.find(root => {
    const delta = path.relative(root, absolute)
    return delta !== '..' && !delta.startsWith('..' + path.sep) && !path.isAbsolute(delta)
  })
  // For a one-off external request, start at the volume root so the same
  // no-links checks still cover every component after explicit approval.
  const root = within ?? path.parse(absolute).root
  return { root, absolute, relative: path.relative(root, absolute) || '.', external: !within }
}

export function scopeAction(roots: string[], name: NativeName, args: Args) {
  const file = locate(roots, args.path === undefined ? '.' : args.path)
  const output = ['office_edit', 'office_create', 'office_convert'].includes(name) ? locate(roots, args.output) : undefined
  const images = []
  if ((name === 'office_create' || name === 'office_edit') && args.images !== undefined) {
    if (!Array.isArray(args.images) || args.images.length > 16) throw new Error('一次最多插入 16 张图片')
    for (const value of args.images) {
      const image = locate(roots, value)
      if (image.external || image.root !== file.root) throw new Error('图片必须位于源工作目录内')
      images.push(image)
    }
  }
  return {
    root: file.root, outputRoot: output?.root,
    args: { ...args, path: file.relative, ...(output && { output: output.relative }), ...(images.length && { images: images.map(i => i.relative) }) },
    paths: output ? [file.absolute, ...images.map(i => i.absolute), output.absolute] : [file.absolute],
    external: file.external || !!output?.external,
  }
}
