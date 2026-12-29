import { BrowserWindow, session } from 'electron'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { randomUUID } from 'node:crypto'

// The renderer is disposable. It gets neither Cognia's preload nor the user's
// cookies, local paths, network access or the ability to open another window.
export async function renderDiagram(engine:'drawio'|'mermaid', source:string, signal:AbortSignal) {
  signal.throwIfAborted()
  const isolated = session.fromPartition('diagram-' + randomUUID())
  isolated.webRequest.onBeforeRequest((request,done) => done({cancel:!request.url.startsWith('data:')}))
  isolated.setPermissionRequestHandler((_contents,_permission,done) => done(false))
  isolated.setPermissionCheckHandler(() => false)
  const win = new BrowserWindow({show:false, width:1500,height:1200, frame:false, backgroundColor:'#ffffff',
    webPreferences:{session:isolated, sandbox:true,contextIsolation:true,nodeIntegration:false,
      backgroundThrottling:false,offscreen:true,webSecurity:true}})
  const web = win.webContents
  web.setWindowOpenHandler(()=>({action:'deny'}))
  web.on('will-navigate',event=>event.preventDefault())
  const close = () => { if (!win.isDestroyed()) win.destroy() }
  signal.addEventListener('abort',close,{once:true})
  const timeout = setTimeout(close,20000)
  try {
    const file = engine === 'drawio' ? 'drawio/viewer-static.min.js.gz' : 'mermaid.min.js'
    const bytes = await readFile(path.join(__dirname,'engines',file))
    const script = engine === 'drawio' ? gunzipSync(bytes).toString() : bytes.toString()
    const html = `<!doctype html><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
      <style>body{margin:0;background:white;overflow:hidden}#chart{transform-origin:0 0;font-family:Arial,sans-serif}</style>
      <div id="chart"></div>`
    await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html))
    await web.executeJavaScript('window.onDrawioViewerLoad=()=>{};window.mxLoadResources=false;window.mxLoadStylesheets=false;\n'+script+'\n;void 0')
    if (engine==='drawio' && !source.startsWith('<')) {
      const converter = await readFile(path.join(__dirname,'engines/drawio/drawio-mermaid.min.js.gz'))
      await web.executeJavaScript(gunzipSync(converter).toString()+'\n;void 0')
    }
    // Source crosses as a JSON string, never as executable HTML or code.
    const bounds = await web.executeJavaScript(`(async (source) => {
      const chart = document.getElementById('chart')
      let x=0, y=0, w, h
      if (${engine==='drawio'}) {
        if (!source.startsWith('<')) {
          source = mxMermaidToDrawio.parseText(source)
          if (!source) throw Error('Unsupported Mermaid source. Use uncompressed draw.io XML.')
        }
        const doc = new DOMParser().parseFromString(source,'application/xml')
        if (!['mxGraphModel','mxfile'].includes(doc.documentElement.nodeName) || doc.querySelector('parsererror'))
          throw Error('Invalid draw.io XML. Use a complete mxGraphModel or mxfile.')
        const model = doc.querySelector('mxGraphModel')
        if (!model || !model.querySelector('mxCell[vertex="1"]')) throw Error('Use uncompressed draw.io XML with at least one vertex.')
        chart.style.width='1500px'
        chart.style.height='1200px'
        const graph = new Graph(chart)
        graph.setEnabled(false)
        new mxCodec(doc).decode(model,graph.getModel())
        graph.view.validate()
        const box = graph.getGraphBounds()
        x=box.x; y=box.y; w=box.width; h=box.height
      } else {
        mermaid.initialize({startOnLoad:false, securityLevel:'strict',theme:'neutral',htmlLabels:false,
          fontFamily:'Arial, sans-serif',maxEdges:500,suppressErrorRendering:true})
        const result=await mermaid.render('cognia_diagram',source)
        chart.innerHTML=result.svg
        const svg=chart.querySelector('svg')
        w=svg.viewBox.baseVal.width; h=svg.viewBox.baseVal.height
        svg.style.cssText='display:block;max-width:none;width:'+w+'px;height:'+h+'px'
      }
      if (!(w>0 && h>0 && w<50000 && h<50000)) throw Error('Empty or oversized diagram')
      const scale=Math.min(3,3200/Math.max(w,h),3500/devicePixelRatio/Math.max(w,h))
      chart.style.transform='translate('+(24-x*scale)+'px,'+(24-y*scale)+'px) scale('+scale+')'
      await document.fonts.ready
      return [Math.ceil(w*scale)+48,Math.ceil(h*scale)+48]
    })(${JSON.stringify(source)})`) as [number,number]
    win.setContentSize(...bounds)
    await web.executeJavaScript('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))')
    signal.throwIfAborted()
    const image = await new Promise<Electron.NativeImage>((resolve, reject) => {
      const repaint = () => web.invalidate()
      const timer = setInterval(repaint,100)
      web.on('paint', (_event, _dirty, frame) => {
        if (frame.isEmpty()) return
        const size = frame.getSize()
        if (Math.abs(size.width - bounds[0] * size.height / bounds[1]) > Math.max(4, size.width * 0.025)) return
        clearInterval(timer)
        resolve(frame)
      })
      web.once('destroyed', () => {
        clearInterval(timer)
        reject(new Error('图表渲染超时或已取消'))
      })
      repaint()
    })
    if (image.isEmpty()) throw new Error('空白图表')
    return image.toPNG()
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort',close)
    close()
  }
}
