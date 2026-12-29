// Make the rendered SVG self-contained. Mermaid normally relies on the
// containing element for its width and emits HTML labels in foreignObject.
export function diagramUrl(markup: string) {
  const template = document.createElement('template')
  template.innerHTML = markup
  const svg = template.content.querySelector('svg')
  if (!svg) throw new Error('无法读取 Mermaid 图表')
  const { width, height } = svg.viewBox.baseVal
  if (width > 0 && height > 0) {
    svg.setAttribute('width', String(Math.ceil(width)))
    svg.setAttribute('height', String(Math.ceil(height)))
    svg.style.maxWidth = 'none'
  }
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg))
}

export async function diagramPng(url: string, dark: boolean) {
  const image = new Image()
  image.src = url
  await image.decode()
  const width = image.naturalWidth
  const height = image.naturalHeight
  if (!width || !height) throw new Error('图表尺寸无效')
  const scale = Math.min(3, 4096 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * scale) + 40
  canvas.height = Math.ceil(height * scale) + 40
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('不能创建画布')
  ctx.fillStyle = dark ? '#18181b' : '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 20, 20, width * scale, height * scale)
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('生成 PNG 失败')), 'image/png')
  })
}
