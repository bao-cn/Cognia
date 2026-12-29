import { pathToFileURL } from 'node:url'

export function rendererTrust(entry: string, devServerUrl?: string) {
  const dev = devServerUrl ? URL.parse(devServerUrl) : null
  const file = pathToFileURL(entry)
  return (url: string) => {
    // Electron may report an empty frame URL before the first navigation commits.
    const frame = URL.parse(url)
    if (!frame) return false
    if (devServerUrl) {
      return !!dev && (dev.protocol === 'http:' || dev.protocol === 'https:')
        && frame.protocol === dev.protocol && frame.origin === dev.origin
    }
    return frame.protocol === 'file:' && frame.host === file.host && frame.pathname === file.pathname
  }
}
